import os
import re
import time
import yaml
from pathlib import Path
from crewai import Agent, Crew, Process, Task, LLM
from dotenv import load_dotenv
import litellm
from src.tools import search_ecommerce_tool, fetch_and_convert_html_tool, url_registry
from src.models import (
    SuggestedKeywords,
    SearchResults,
    AllExtractedProducts,
    ProductRankings
)

load_dotenv()

# Patch litellm.completion to remove 'cache_breakpoint' which Groq API rejects
_original_litellm_completion = litellm.completion

def _patched_completion(*args, **kwargs):
    if "messages" in kwargs and isinstance(kwargs["messages"], list):
        for msg in kwargs["messages"]:
            if isinstance(msg, dict):
                msg.pop("cache_breakpoint", None)

    groq_k1 = (os.getenv("GROQ_API_KEY") or "").strip()
    groq_k2 = (os.getenv("GROQ_API_KEY2") or "").strip()

    # Resilient retry loop: handles Groq tool_use_failed and 429 rate limits (with key rotation)
    for attempt in range(4):
        try:
            return _original_litellm_completion(*args, **kwargs)
        except Exception as exc:
            err_text = str(exc)
            if "tool_use_failed" in err_text and attempt < 3:
                continue

            is_rate_limit = (
                "rate_limit_exceeded" in err_text
                or "RateLimitError" in type(exc).__name__
                or "429" in err_text
            )
            if is_rate_limit and attempt < 3:
                # 1. Immediately rotate to the alternate Groq key if available
                cur_key = (kwargs.get("api_key") or "").strip()
                if groq_k1 and groq_k2 and str(kwargs.get("model", "")).startswith("groq/"):
                    alt_key = groq_k2 if cur_key == groq_k1 else groq_k1
                    if alt_key and alt_key != cur_key and attempt == 0:
                        kwargs["api_key"] = alt_key
                        continue

                # 2. Otherwise respect Groq's retry-after hint (capped at 35s) and retry
                wait_match = re.search(r"try again in\s+(\d+(?:\.\d+)?)s", err_text)
                wait_secs = min(35.0, float(wait_match.group(1)) + 1.0) if wait_match else 12.0
                time.sleep(wait_secs)
                continue

            raise

litellm.completion = _patched_completion
litellm.drop_params = True
litellm.modify_params = True
litellm.num_retries = 3

class ProductSearchCrew:
    """Product Search & Web Report Crew with Structured Pydantic Outputs using Groq LLM"""

    def __init__(self, enable_ranking: bool = False):
        self.enable_ranking = enable_ranking
        config_dir = Path(__file__).parent / "config"
        
        with open(config_dir / "agents.yaml", "r", encoding="utf-8") as f:
            self.agents_config = yaml.safe_load(f)
            
        with open(config_dir / "tasks.yaml", "r", encoding="utf-8") as f:
            self.tasks_config = yaml.safe_load(f)

        # Configure per-stage models & API keys to balance Groq + Gemini free quotas
        load_dotenv(override=True)
        default_model = os.getenv("GROQ_MODEL", "groq/openai/gpt-oss-20b")

        self.llm = self._build_llm(default_model, "GROQ_API_KEY")
        self.keywords_llm = self._build_llm(
            os.getenv("KEYWORDS_MODEL")
            or os.getenv("GROQ_MODEL_KEYWORDS", "groq/qwen/qwen3.8-27b"),
            os.getenv("KEYWORDS_API_KEY_ENV", "GROQ_API_KEY2"),
        )
        self.search_llm = self._build_llm(
            os.getenv("SEARCH_MODEL")
            or os.getenv("GROQ_MODEL_SEARCH", "groq/qwen/qwen3.8-27b"),
            os.getenv("SEARCH_API_KEY_ENV", "GROQ_API_KEY"),
        )
        self.extract_llm = self._build_llm(
            os.getenv("EXTRACT_MODEL")
            or os.getenv("GROQ_MODEL_EXTRACT", "gemini/gemini-2.5-flash"),
            os.getenv("EXTRACT_API_KEY_ENV", "GEMINI_API_KEY"),
        )
        self.report_llm = self._build_llm(
            os.getenv("REPORT_MODEL")
            or os.getenv("GROQ_MODEL_REPORT", "groq/allam-2-7b"),
            os.getenv("REPORT_API_KEY_ENV", "GROQ_API_KEY2"),
        )

    def _resolve_api_key(self, model_name: str, preferred_env: str) -> str | None:
        key = (os.getenv(preferred_env) or "").strip()
        if key:
            return key
        # Provider-aware fallback if preferred secondary key is not set
        if model_name.startswith("gemini/"):
            return (os.getenv("GEMINI_API_KEY") or "").strip() or None
        return (
            (os.getenv("GROQ_API_KEY") or "").strip()
            or (os.getenv("GROQ_API_KEY2") or "").strip()
            or None
        )

    def _build_llm(self, model_name: str, preferred_key_env: str) -> LLM:
        api_key = self._resolve_api_key(model_name, preferred_key_env)
        kwargs: dict = {"model": model_name, "drop_params": True, "is_litellm": True}
        if api_key:
            kwargs["api_key"] = api_key
        return LLM(**kwargs)

    def keyword_extractor_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['keyword_extractor'],
            llm=self.keywords_llm,
            verbose=True
        )

    def commerce_searcher_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['commerce_searcher'],
            tools=[search_ecommerce_tool],
            llm=self.search_llm,
            verbose=True
        )

    def content_extractor_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['content_extractor'],
            tools=[fetch_and_convert_html_tool],
            llm=self.extract_llm,
            max_iter=6,
            verbose=True
        )

    def product_ranking_agent(self) -> Agent:
        """Optional 5th Agent for ranking and evaluation separate from extraction."""
        return Agent(
            config=self.agents_config['product_ranking_agent'],
            llm=self.llm,
            verbose=True
        )

    def web_report_generator_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['web_report_generator'],
            llm=self.report_llm,
            verbose=True
        )

    def crew(self) -> Crew:
        # Reset URL Registry for fresh session execution
        url_registry.approved_urls.clear()

        # Create agents
        agent1 = self.keyword_extractor_agent()
        agent2 = self.commerce_searcher_agent()
        agent3 = self.content_extractor_agent()
        agent4 = self.web_report_generator_agent()

        # Create tasks with Pydantic structured outputs and intermediate JSON save files
        task1 = Task(
            config=self.tasks_config['extract_keywords_task'],
            agent=agent1,
            output_json=SuggestedKeywords,
            output_file='output/step_1_keywords.json'
        )
        
        task2 = Task(
            config=self.tasks_config['search_products_task'],
            agent=agent2,
            output_json=SearchResults,
            output_file='output/step_2_search_results.json'
        )

        task3 = Task(
            config=self.tasks_config['scrape_product_details_task'],
            agent=agent3,
            output_json=AllExtractedProducts,
            output_file='output/step_3_extracted_products.json'
        )

        agents_list = [agent1, agent2, agent3]
        tasks_list = [task1, task2, task3]

        # Optional 5th Ranking Agent step (disabled by default)
        if self.enable_ranking:
            agent_rank = self.product_ranking_agent()
            task_rank = Task(
                config=self.tasks_config['rank_products_task'],
                agent=agent_rank,
                output_json=ProductRankings,
                output_file='output/step_4_rankings.json'
            )
            agents_list.append(agent_rank)
            tasks_list.append(task_rank)

        task_report = Task(
            config=self.tasks_config['generate_web_report_task'],
            agent=agent4,
            output_file='output/report.html'
        )
        agents_list.append(agent4)
        tasks_list.append(task_report)

        return Crew(
            agents=agents_list,
            tasks=tasks_list,
            process=Process.sequential,
            max_rpm=25,
            verbose=True
        )
