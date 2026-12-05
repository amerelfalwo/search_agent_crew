from typing import List, Optional
from pydantic import BaseModel, Field

class SuggestedKeywords(BaseModel):
    keywords: List[str] = Field(..., description="List of extracted product search keywords.")
    currency: str = Field(..., description="Explicit 3-letter currency code, e.g. EGP, SAR, USD.")
    budget: Optional[float] = Field(None, description="Numeric budget limit if specified.")

class ProductURL(BaseModel):
    url: str = Field(..., description="Verbatim product page URL returned by the search tool.")
    store: str = Field(..., description="E-commerce store identifier: 'amazon', 'noon', or 'jumia'.")

class SearchResults(BaseModel):
    results: List[ProductURL] = Field(default_factory=list, description="List of approved verbatim product URLs.")

class ProductSpec(BaseModel):
    specification_name: str = Field(..., description="Name of the product specification.")
    specification_value: str = Field(..., description="Value of the product specification.")

class ExtractedProduct(BaseModel):
    page_url: str = Field(..., description="Verbatim product page URL.")
    store_name: str = Field(..., description="Store name identified from URL domain.")
    product_title: str = Field(..., description="Product title extracted from page.")
    price: float = Field(0.0, description="Numeric product price.")
    currency: str = Field("EGP", description="3-letter currency code.")
    specs: List[ProductSpec] = Field(default_factory=list, description="List of product specifications.")
    rating: Optional[str] = Field(None, description="Product rating if available.")
    availability: Optional[str] = Field(None, description="Stock availability status.")

class AllExtractedProducts(BaseModel):
    products: List[ExtractedProduct] = Field(default_factory=list, description="List of extracted product details.")
    failed_stores: List[str] = Field(default_factory=list, description="List of stores that returned zero results.")

class ProductRank(BaseModel):
    rank: int = Field(..., description="Rank from 1 (best) to 5.")
    product_title: str = Field(..., description="Product title.")
    score_notes: str = Field(..., description="Notes justifying rank based strictly on extracted specs and price.")

class ProductRankings(BaseModel):
    rankings: List[ProductRank] = Field(default_factory=list, description="List of ranked products.")
