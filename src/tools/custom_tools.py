import os
import requests
from bs4 import BeautifulSoup
from duckduckgo_search import DDGS
from crewai.tools import tool

@tool("Search E-Commerce Stores")
def search_ecommerce_tool(query: str) -> str:
    """
    Searches online e-commerce stores (e.g. Amazon, Noon, etc.) using DuckDuckGo search.
    Takes a search query string and returns top relevant product URLs and snippets.
    """
    try:
        ddgs = DDGS()
        # Append target e-commerce platforms if not present
        search_query = f"{query} (site:amazon.eg OR site:noon.com OR site:amazon.sa OR site:jumia.com.eg OR site:amazon.com)"
        results = list(ddgs.text(search_query, max_results=6))
        
        if not results:
            # Fallback search without strict site filter
            results = list(ddgs.text(f"{query} store buy online price", max_results=6))

        formatted_results = []
        for index, r in enumerate(results, 1):
            formatted_results.append(
                f"Result #{index}:\n"
                f"Title: {r.get('title', 'N/A')}\n"
                f"URL: {r.get('href', 'N/A')}\n"
                f"Snippet: {r.get('body', 'N/A')}\n"
            )
        
        return "\n---\n".join(formatted_results) if formatted_results else "No relevant e-commerce search results found."
    except Exception as e:
        return f"Error during web search: {str(e)}"

@tool("Fetch and Convert HTML to Text")
def fetch_and_convert_html_tool(url: str) -> str:
    """
    Fetches the web HTML content of a given URL and converts it into clean, readable plain text/markdown.
    Extracts main product metadata, headers, price text, specs, and details.
    """
    try:
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, Gecko) Chrome/120.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7",
        }
        response = requests.get(url, headers=headers, timeout=12)
        response.raise_for_status()

        soup = BeautifulSoup(response.text, "lxml")

        # Remove irrelevant tags
        for tag in soup(["script", "style", "nav", "footer", "header", "svg", "noscript", "iframe"]):
            tag.decompose()

        # Extract title
        title = soup.title.string.strip() if soup.title and soup.title.string else "No Title Found"

        # Extract text blocks
        lines = (line.strip() for line in soup.get_text().splitlines())
        chunks = (phrase.strip() for line in lines for phrase in line.split("  "))
        clean_text = "\n".join(chunk for chunk in chunks if chunk)

        # Limit text length to prevent exceeding token limits
        max_length = 6000
        trimmed_text = clean_text[:max_length]

        return (
            f"Source URL: {url}\n"
            f"Page Title: {title}\n\n"
            f"--- EXTRACTED PAGE TEXT CONTENT ---\n"
            f"{trimmed_text}"
        )
    except Exception as e:
        return f"Failed to fetch and parse URL '{url}': {str(e)}"
