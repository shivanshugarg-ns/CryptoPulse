from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class CoinSearchResult(BaseModel):
    id: str
    name: str
    symbol: str
    market_cap_rank: int | None = None


class WatchlistItemCreate(BaseModel):
    coin_id: str


class PriceAlertCreate(BaseModel):
    direction: Literal["above", "below"]
    target_price_usd: float


class PriceAlertOut(BaseModel):
    id: int
    direction: str
    target_price_usd: float
    triggered: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class WatchlistItemOut(BaseModel):
    id: int
    coin_id: str
    symbol: str
    name: str
    created_at: datetime
    alerts: list[PriceAlertOut] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class WatchlistItemMarket(BaseModel):
    id: int
    coin_id: str
    symbol: str
    name: str
    created_at: datetime
    alerts: list[PriceAlertOut] = Field(default_factory=list)
    price_usd: float | None = None
    usd_24h_change: float | None = None

    model_config = {"from_attributes": True}
