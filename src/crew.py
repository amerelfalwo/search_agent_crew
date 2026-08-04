import os
import yaml
from pathlib import Path
from crewai import Agent, Crew, Process, Task, LLM
from dotenv import load_dotenv
import litellm
from src.tools import search_ecommerce_tool, fetch_and_convert_html_tool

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

class ProductSearchCrew:
    """Product Search & Web Report Crew with 4 Agents using Groq LLM"""

    def __init__(self):
        config_dir = Path(__file__).parent / "config"
        
        with open(config_dir / "agents.yaml", "r", encoding="utf-8") as f:
            self.agents_config = yaml.safe_load(f)
            
        with open(config_dir / "tasks.yaml", "r", encoding="utf-8") as f:
            self.tasks_config = yaml.safe_load(f)

        # Configure Groq LLM
        groq_key = os.getenv("GROQ_API_KEY")
        model_name = os.getenv("GROQ_MODEL", "groq/llama-3.3-70b-versatile")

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

    def web_report_generator_agent(self) -> Agent:
        return Agent(
            config=self.agents_config['web_report_generator'],
            llm=self.llm,
            verbose=True
        )

    def crew(self) -> Crew:
        # Create agents
        agent1 = self.keyword_extractor_agent()
        agent2 = self.commerce_searcher_agent()
        agent3 = self.content_extractor_agent()
        agent4 = self.web_report_generator_agent()

        # Create tasks
        task1 = Task(
            config=self.tasks_config['extract_keywords_task'],
            agent=agent1
        )
        
        task2 = Task(
            config=self.tasks_config['search_products_task'],
            agent=agent2
        )

        task3 = Task(
            config=self.tasks_config['scrape_product_details_task'],
            agent=agent3
        )

        task4 = Task(
            config=self.tasks_config['generate_web_report_task'],
            agent=agent4,
            output_file='output/report.html'
        )

        return Crew(
            agents=[agent1, agent2, agent3, agent4],
            tasks=[task1, task2, task3, task4],
            process=Process.sequential,
            verbose=True
        )
