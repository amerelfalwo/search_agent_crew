import re
import requests
from urllib.parse import urlparse
from bs4 import BeautifulSoup
try:
    from ddgs import DDGS
except ImportError:
    from duckduckgo_search import DDGS
from crewai.tools import BaseTool
from pydantic import BaseModel, Field, ConfigDict
from typing import Literal

class URLRegistry:
    """Registry to track verbatim URLs returned by search_ecommerce_tool to block LLM hallucinated URLs."""
    def __init__(self):
        self.approved_urls = set()

    def register(self, urls: list[str]):
        for u in urls:
            if u:
                self.approved_urls.add(u.strip())

    def is_approved(self, url: str) -> bool:
        if not url:
            return False
        clean_url = url.strip()
        # Direct match or query string match
        if clean_url in self.approved_urls:
            return True
        # Domain & path matching sanity check for url query parameters
        clean_base = clean_url.split("?")[0].rstrip("/")
        for approved in self.approved_urls:
            approved_base = approved.split("?")[0].rstrip("/")
            if clean_base == approved_base:
                return True
        return False

# Global instance shared across tool executions during crew run
url_registry = URLRegistry()

def clean_scraped_text(text: str) -> str:
    """Removes Bidi control characters stuck in scraped prices from Arabic web pages and fixes duplicated currency codes."""
    # Removes LRM, RLM, LRE, RLE, PDF, LRO, RLO, LRI, RLI, FSI, PDI
    text = re.sub(r'[\u200e\u200f\u202a-\u202e\u2066-\u2069]', '', text)
    # Fixes duplicated currency codes (e.g. EGPEGP -> EGP)
    text = re.sub(r'\b(EGP|SAR|USD|GBP)\1\b', r'\1', text)
    text = re.sub(r'\b(EGP|SAR|USD|GBP)\s+\1\b', r'\1', text)
    return text

def verify_store_match(url: str, claimed_store: str) -> bool:
    """Verifies that the actual netloc domain of the URL matches the claimed store name."""
    try:
        netloc = urlparse(url).netloc.lower()
        claimed = claimed_store.lower()
        if "amazon" in claimed:
            return "amazon.eg" in netloc or "amazon.sa" in netloc or "amazon.com" in netloc
        elif "noon" in claimed:
            return "noon.com" in netloc
        elif "jumia" in claimed:
            return "jumia.com.eg" in netloc or "jumia.com" in netloc
        return False
    except Exception:
        return False

class SearchEcommerceInput(BaseModel):
    """Input for SearchEcommerceTool."""
    model_config = ConfigDict(extra='ignore')
    query: str = Field(..., description="The search query string to find e-commerce products.")
    store: str = Field("amazon", description="Target e-commerce store: 'amazon', 'noon', or 'jumia'.")

class SearchEcommerceTool(BaseTool):
    name: str = "search_ecommerce_tool"
    description: str = "Searches a specific online store ('amazon', 'noon', or 'jumia') for product links."
    args_schema: type[BaseModel] = SearchEcommerceInput

    def _run(self, query: str = "", store: str = "amazon", **kwargs) -> str:
        try:
            if not query and "query" in kwargs:
                query = kwargs["query"]
            if not isinstance(query, str):
                query = str(query)
            query_str = query.strip()

            if "store" in kwargs and kwargs["store"]:
                store = str(kwargs["store"])
            store_str = store.strip().lower()

            # Store site filters (prefer Egypt storefronts)
            site_filters = {
                "amazon": "site:amazon.eg",
                "noon": "site:noon.com/egypt-en",
                "jumia": "site:jumia.com.eg",
            }
            target_domain_map = {
                "amazon": "amazon.eg",
                "noon": "noon.com",
                "jumia": "jumia.com.eg",
            }
            site_filter = site_filters.get(store_str, f"site:{store_str}")
            required_domain = target_domain_map.get(store_str, store_str)

            # Try multiple query/backend combinations; ddgs raises on empty results
            attempts = [
                (f"{query_str} {site_filter}", "bing"),
                (f"{query_str} {site_filter}", "yahoo"),
                (f"{query_str} {required_domain} egypt", "bing"),
                (f"{query_str} {required_domain} egypt", "yahoo"),
                (f"{query_str} site:{required_domain}", "bing"),
            ]

            approved_results = []
            seen_urls: set[str] = set()

            for search_query, backend in attempts:
                try:
                    raw_results = list(
                        DDGS().text(search_query, max_results=6, backend=backend)
                    )
                except Exception:
                    continue

                for r in raw_results:
                    href = (r.get("href") or "").strip()
                    if not href or href in seen_urls:
                        continue
                    netloc = urlparse(href).netloc.lower()
                    if "bing.com" in netloc:
                        continue
                    if (
                        required_domain in netloc
                        or (store_str == "amazon" and "amazon" in netloc)
                        or (store_str == "jumia" and "jumia" in netloc)
                    ):
                        seen_urls.add(href)
                        approved_results.append(r)

                if len(approved_results) >= 3:
                    break

            if not approved_results:
                return f"No e-commerce results found for {store_str}."

            # Prefer direct product pages (/dp/, /p/, .html) over generic category listings
            def _product_priority(item: dict) -> int:
                u = (item.get("href") or "").lower()
                if "/dp/" in u or "/p/" in u or u.endswith(".html"):
                    return 0
                return 1

            approved_results.sort(key=_product_priority)
            # Keep top 3 verified results per store for fast scraping & low token usage
            approved_results = approved_results[:3]

            # Register approved URLs in the global URLRegistry
            approved_urls = [r.get('href') for r in approved_results if r.get('href')]
            url_registry.register(approved_urls)

            formatted_results = []
            for index, r in enumerate(approved_results, 1):
                snippet = clean_scraped_text(r.get('body', 'N/A')[:100])
                formatted_results.append(
                    f"Result #{index} [{store_str.upper()}]:\n"
                    f"Title: {r.get('title', 'N/A')[:90]}\n"
                    f"URL: {r.get('href', 'N/A')}\n"
                    f"Snippet: {snippet}...\n"
                )

            return "\n---\n".join(formatted_results)
        except Exception as e:
            return f"Search error for {store}: {str(e)}"

class FetchHtmlInput(BaseModel):
    """Input for FetchHtmlTool."""
    model_config = ConfigDict(extra='ignore')
    url: str = Field(..., description="Target product page URL string. Pass a valid quoted URL string.")

class FetchHtmlTool(BaseTool):
    name: str = "fetch_and_convert_html_tool"
    description: str = "Fetches web HTML content for an approved product URL and returns compact plain text."
    args_schema: type[BaseModel] = FetchHtmlInput

    def _run(self, url: str = "", **kwargs) -> str:
        try:
            if not url and "url" in kwargs:
                url = kwargs["url"]
            if not isinstance(url, str):
                url = str(url)
            clean_url = url.strip()

            # Security check against URL Registry
            if not url_registry.is_approved(clean_url):
                return (
                    "REJECTED: URL was not returned by search_ecommerce_tool. "
                    "Fabricated or guessed URLs are not permitted."
                )

            headers = {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, Gecko) Chrome/120.0.0.0 Safari/537.36"
                ),
                "Accept-Language": "ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7",
            }
            response = requests.get(clean_url, headers=headers, timeout=4)
            response.raise_for_status()

            soup = BeautifulSoup(response.text, "lxml")

            for tag in soup(["script", "style", "nav", "footer", "header", "svg", "noscript", "iframe", "form"]):
                tag.decompose()

            title = soup.title.string.strip() if soup.title and soup.title.string else "Product Page"
            title = clean_scraped_text(title)

            lines = (line.strip() for line in soup.get_text().splitlines())
            chunks = (phrase.strip() for line in lines for phrase in line.split("  "))
            clean_text = "\n".join(chunk for chunk in chunks if chunk)

            trimmed_text = clean_scraped_text(clean_text[:1800])

            return (
                f"URL: {clean_url}\n"
                f"Title: {title}\n"
                f"Page Text Snippet:\n{trimmed_text}"
            )
        except Exception as e:
            return f"Could not scrape {clean_url}: {str(e)}"

# Instances for easy import
search_ecommerce_tool = SearchEcommerceTool()
fetch_and_convert_html_tool = FetchHtmlTool()
