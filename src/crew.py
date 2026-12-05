import os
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
    return _original_litellm_completion(*args, **kwargs)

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

        # Configure Groq LLM
        groq_key = os.getenv("GROQ_API_KEY")
        model_name = os.getenv("GROQ_MODEL", "groq/llama-3.1-8b-instant")

        if groq_key:
            os.environ["GROQ_API_KEY"] = groq_key
            self.llm = LLM(model=model_name, api_key=groq_key, drop_params=True)
        else:
            self.llm = LLM(model=model_name, drop_params=True)

    def keyword_extractor_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['keyword_extractor'],
            llm=self.llm,
            verbose=True
        )

    def commerce_searcher_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['commerce_searcher'],
            tools=[search_ecommerce_tool],
            llm=self.llm,
            verbose=True
        )

    def content_extractor_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['content_extractor'],
            tools=[fetch_and_convert_html_tool],
            llm=self.llm,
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
            llm=self.llm,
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
            max_rpm=5,
            verbose=True
        )
