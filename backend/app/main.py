import os

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models, schemas
from .database import Base, engine
from .deps import get_db


app = FastAPI()


cors_origins_env = os.getenv(
    "CORS_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080"
)
allowed_origins = [o.strip() for o in cors_origins_env.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


@app.on_event("startup")
def on_startup() -> None:
    Base.metadata.create_all(bind=engine)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


COINGECKO_BASE_URL = os.getenv("COINGECKO_BASE_URL", "https://api.coingecko.com/api/v3")


def _normalize_symbol(value: str) -> str:
    return value.strip().lower()


@app.get("/api/coins/search", response_model=list[schemas.CoinSearchResult])
async def search_coins(q: str = Query(min_length=1, max_length=50)) -> list[schemas.CoinSearchResult]:
    url = f"{COINGECKO_BASE_URL}/search"
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(url, params={"query": q})
        resp.raise_for_status()
        payload = resp.json()

    coins = payload.get("coins", [])
    results: list[schemas.CoinSearchResult] = []
    for c in coins[:20]:
        results.append(
            schemas.CoinSearchResult(
                id=c.get("id"),
                name=c.get("name"),
                symbol=_normalize_symbol(c.get("symbol", "")),
                market_cap_rank=c.get("market_cap_rank"),
            )
        )
    return results


@app.get("/api/coins/trending", response_model=list[schemas.CoinSearchResult])
async def trending_coins() -> list[schemas.CoinSearchResult]:
    url = f"{COINGECKO_BASE_URL}/search/trending"
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        payload = resp.json()

    coins = payload.get("coins", [])
    results: list[schemas.CoinSearchResult] = []
    for c in coins[:20]:
        item = c.get("item") or {}
        results.append(
            schemas.CoinSearchResult(
                id=item.get("id"),
                name=item.get("name"),
                symbol=_normalize_symbol(item.get("symbol", "")),
                market_cap_rank=item.get("market_cap_rank"),
            )
        )
    return results


@app.get("/api/watchlist", response_model=list[schemas.WatchlistItemMarket])
async def get_watchlist(db: Session = Depends(get_db)) -> list[schemas.WatchlistItemMarket]:
    items = list(
        db.scalars(select(models.WatchlistItem).order_by(models.WatchlistItem.id.desc())).all()
    )

    coin_ids = [i.coin_id for i in items]
    market_by_id: dict[str, dict] = {}

    if coin_ids:
        url = f"{COINGECKO_BASE_URL}/simple/price"
        async with httpx.AsyncClient(timeout=10.0) as client:
            try:
                resp = await client.get(
                    url,
                    params={
                        "ids": ",".join(coin_ids),
                        "vs_currencies": "usd",
                        "include_24hr_change": "true",
                    },
                )
                resp.raise_for_status()
            except httpx.HTTPStatusError as exc:
                status_code = exc.response.status_code if exc.response is not None else None
                if status_code == 429:
                    raise HTTPException(
                        status_code=503,
                        detail="Price provider is rate limiting requests. Please try again in a minute.",
                    )
                raise HTTPException(
                    status_code=502,
                    detail="Failed to fetch market prices from provider.",
                )
            except httpx.RequestError:
                raise HTTPException(
                    status_code=502,
                    detail="Unable to reach market data provider.",
                )

            market_by_id = resp.json()

    out: list[schemas.WatchlistItemMarket] = []
    needs_commit = False
    for item in items:
        market = market_by_id.get(item.coin_id) or {}
        current_usd = market.get("usd")
        if current_usd is not None:
            for alert in item.alerts:
                if alert.triggered:
                    continue

                if alert.direction == "above" and current_usd >= alert.target_price_usd:
                    alert.triggered = True
                    needs_commit = True
                elif alert.direction == "below" and current_usd <= alert.target_price_usd:
                    alert.triggered = True
                    needs_commit = True

        out.append(
            schemas.WatchlistItemMarket(
                id=item.id,
                coin_id=item.coin_id,
                symbol=item.symbol,
                name=item.name,
                created_at=item.created_at,
                alerts=[schemas.PriceAlertOut.model_validate(a) for a in item.alerts],
                price_usd=market.get("usd"),
                usd_24h_change=market.get("usd_24h_change"),
            )
        )

    if needs_commit:
        db.commit()

    return out


@app.post("/api/watchlist", response_model=schemas.WatchlistItemOut, status_code=201)
async def add_to_watchlist(
    payload: schemas.WatchlistItemCreate, db: Session = Depends(get_db)
) -> schemas.WatchlistItemOut:
    existing = db.scalar(
        select(models.WatchlistItem).where(models.WatchlistItem.coin_id == payload.coin_id)
    )
    if existing:
        return schemas.WatchlistItemOut.model_validate(existing)

    url = f"{COINGECKO_BASE_URL}/coins/{payload.coin_id}"
    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            resp = await client.get(
                url,
                params={
                    "localization": "false",
                    "tickers": "false",
                    "market_data": "false",
                    "community_data": "false",
                    "developer_data": "false",
                    "sparkline": "false",
                },
            )
            if resp.status_code == 404:
                raise HTTPException(status_code=404, detail="Coin not found")
            resp.raise_for_status()
        except httpx.HTTPStatusError as exc:
            status_code = exc.response.status_code if exc.response is not None else None
            if status_code == 429:
                raise HTTPException(
                    status_code=503,
                    detail="Price provider is rate limiting requests. Please try again in a minute.",
                )
            raise HTTPException(
                status_code=502,
                detail="Failed to fetch coin details from provider.",
            )
        except httpx.RequestError:
            raise HTTPException(
                status_code=502,
                detail="Unable to reach coin data provider.",
            )

        coin = resp.json()

    item = models.WatchlistItem(
        coin_id=coin.get("id"),
        symbol=_normalize_symbol(coin.get("symbol", "")),
        name=coin.get("name"),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return schemas.WatchlistItemOut.model_validate(item)


@app.delete("/api/watchlist/{item_id}", status_code=204)
def remove_from_watchlist(item_id: int, db: Session = Depends(get_db)) -> None:
    item = db.get(models.WatchlistItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Watchlist item not found")

    db.delete(item)
    db.commit()


@app.post("/api/watchlist/{item_id}/alerts", response_model=schemas.PriceAlertOut, status_code=201)
def create_alert(
    item_id: int, payload: schemas.PriceAlertCreate, db: Session = Depends(get_db)
) -> schemas.PriceAlertOut:
    item = db.get(models.WatchlistItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Watchlist item not found")

    alert = models.PriceAlert(
        watchlist_item_id=item.id,
        direction=payload.direction,
        target_price_usd=payload.target_price_usd,
        triggered=False,
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)
    return schemas.PriceAlertOut.model_validate(alert)


@app.delete("/api/alerts/{alert_id}", status_code=204)
def delete_alert(alert_id: int, db: Session = Depends(get_db)) -> None:
    alert = db.get(models.PriceAlert, alert_id)
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")

    db.delete(alert)
    db.commit()
