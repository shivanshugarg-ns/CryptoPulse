import { useEffect, useMemo, useState } from 'react'

async function requestJson(path, options) {
  const res = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  })

  if (res.status === 204) {
    return null
  }

  const text = await res.text()
  const data = text ? JSON.parse(text) : null

  if (!res.ok) {
    const message = data?.detail ?? `Request failed with status ${res.status}`
    throw new Error(message)
  }

  return data
}

export default function App() {
  const [watchlist, setWatchlist] = useState([])
  const [trending, setTrending] = useState([])
  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const [activeAlertItemId, setActiveAlertItemId] = useState(null)
  const [alertDirection, setAlertDirection] = useState('above')
  const [alertTargetUsd, setAlertTargetUsd] = useState('')

  const [watchlistFilter, setWatchlistFilter] = useState('all')
  const [watchlistSort, setWatchlistSort] = useState('name')
  const [watchlistSortDirection, setWatchlistSortDirection] = useState('asc')

  const triggeredAlertsCount = useMemo(() => {
    return watchlist
      .flatMap((w) => w.alerts ?? [])
      .filter((a) => a.triggered).length
  }, [watchlist])

  const totalAlertsCount = useMemo(() => {
    return watchlist
      .flatMap((w) => w.alerts ?? [])
      .length
  }, [watchlist])

  function formatUsd(value) {
    if (value === null || value === undefined) return '—'
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: value >= 1 ? 2 : 6,
      }).format(value)
    } catch {
      return `$${value}`
    }
  }

  function formatPct(value) {
    if (value === null || value === undefined) return '—'
    const sign = value > 0 ? '+' : ''
    return `${sign}${value.toFixed(2)}%`
  }

  function changeClass(value) {
    if (typeof value !== 'number' || Number.isNaN(value)) return ''
    return value >= 0 ? 'pos' : 'neg'
  }

  async function loadWatchlist() {
    const data = await requestJson('/api/watchlist')
    setWatchlist(data)
  }

  async function loadTrending() {
    const data = await requestJson('/api/coins/trending')
    setTrending(data)
  }

  useEffect(() => {
    setLoading(true)
    Promise.all([loadTrending(), loadWatchlist()])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  async function onSearch(e) {
    e.preventDefault()
    const q = query.trim()
    if (!q) return

    setLoading(true)
    setError(null)

    try {
      const data = await requestJson(`/api/coins/search?q=${encodeURIComponent(q)}`)
      setSearchResults(data)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  function clearSearch() {
    setQuery('')
    setSearchResults([])
  }

  async function addToWatchlist(coinId) {
    setLoading(true)
    setError(null)

    try {
      await requestJson('/api/watchlist', {
        method: 'POST',
        body: JSON.stringify({ coin_id: coinId }),
      })
      await loadWatchlist()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  async function removeFromWatchlist(itemId) {
    setLoading(true)
    setError(null)

    try {
      await requestJson(`/api/watchlist/${itemId}`, { method: 'DELETE' })
      await loadWatchlist()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  async function saveAlert(itemId) {
    const target = Number(alertTargetUsd)
    if (!Number.isFinite(target) || target <= 0) {
      setError('Enter a valid USD target price')
      return
    }

    setLoading(true)
    setError(null)

    try {
      await requestJson(`/api/watchlist/${itemId}/alerts`, {
        method: 'POST',
        body: JSON.stringify({
          direction: alertDirection,
          target_price_usd: target,
        }),
      })
      setActiveAlertItemId(null)
      setAlertTargetUsd('')
      await loadWatchlist()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  async function deleteAlert(alertId) {
    setLoading(true)
    setError(null)

    try {
      await requestJson(`/api/alerts/${alertId}`, { method: 'DELETE' })
      await loadWatchlist()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  const discoveryCoins = query.trim() ? searchResults : trending

  const filteredAndSortedWatchlist = useMemo(() => {
    const base = watchlist ?? []

    const filtered = base.filter((item) => {
      const alerts = item.alerts ?? []
      const hasAlerts = alerts.length > 0
      const hasTriggered = alerts.some((a) => a.triggered)

      if (watchlistFilter === 'alerts') return hasAlerts
      if (watchlistFilter === 'triggered') return hasTriggered
      return true
    })

    const sorted = [...filtered]

    sorted.sort((a, b) => {
      let cmp = 0

      if (watchlistSort === 'name') {
        const an = (a.name ?? '').toLowerCase()
        const bn = (b.name ?? '').toLowerCase()
        cmp = an.localeCompare(bn)
      } else if (watchlistSort === 'price') {
        const av = typeof a.price_usd === 'number' ? a.price_usd : 0
        const bv = typeof b.price_usd === 'number' ? b.price_usd : 0
        cmp = av === bv ? 0 : av < bv ? -1 : 1
      } else {
        const av = typeof a.usd_24h_change === 'number' ? a.usd_24h_change : 0
        const bv = typeof b.usd_24h_change === 'number' ? b.usd_24h_change : 0
        cmp = av === bv ? 0 : av < bv ? -1 : 1
      }

      return watchlistSortDirection === 'asc' ? cmp : -cmp
    })

    return sorted
  }, [watchlist, watchlistFilter, watchlistSort, watchlistSortDirection])

  const isInitialLoad = loading && !watchlist.length && !trending.length

  return (
    <>
      {isInitialLoad ? (
        <div className="loadingOverlay">
          <div className="loadingOverlay-inner">
            <div className="spinner" />
            <span>Loading your dashboard…</span>
          </div>
        </div>
      ) : null}

      <div className="container">
        <div className="layout">
          <div className="card topbar">
            <div className="topbar-main">
              <div>
                <h1>CryptoPulse</h1>
                <div className="tagline">Track your favorite coins and price alerts in one place.</div>
                <div className="metricsRow">
                  <div className="badge">
                    <span>Watchlist</span>
                    <span className="small">{watchlist.length} coins</span>
                  </div>
                  <div className="badge">
                    <span>Alerts</span>
                    <span className="small">{totalAlertsCount || 0} total</span>
                  </div>
                  {triggeredAlertsCount > 0 ? (
                    <div className="badge badge-accent">
                      <span>Triggered</span>
                      <span className="small">{triggeredAlertsCount}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="topbar-actions">
                <button
                  className="button secondary"
                  type="button"
                  onClick={() =>
                    loadWatchlist()
                      .catch((e) => setError(e.message))
                  }
                  disabled={loading}
                >
                  Refresh Prices
                </button>
              </div>
            </div>

            <form className="form topbar-search" onSubmit={onSearch}>
              <input
                className="input"
                placeholder="Search coins (e.g., bitcoin, eth)"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={loading}
              />
              <button className="button" type="submit" disabled={loading || !query.trim()}>
                Search
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={clearSearch}
                disabled={loading}
              >
                Clear
              </button>
            </form>
          </div>

          <div className="contentGrid">
            <div className="card panel panel-discover">
              <div className="section-header-row">
                <div className="sectionTitle">Discover</div>
                <div className="small">
                  {query.trim()
                    ? `Showing results for “${query.trim()}”`
                    : 'Trending coins from CoinGecko'}
                </div>
              </div>

              {loading && discoveryCoins.length === 0 ? (
                <div className="loadingText">Loading coins…</div>
              ) : null}

              {discoveryCoins.length ? (
                <ul className="list">
                  {discoveryCoins.map((coin) => (
                    <li key={coin.id} className="item">
                      <div className="left">
                        <div>
                          <div className="title">
                            {coin.name} <span className="muted">({coin.symbol})</span>
                          </div>
                          <div className="small">
                            Rank {coin.market_cap_rank ?? '—'}
                          </div>
                        </div>
                      </div>

                      <button
                        className="button secondary"
                        type="button"
                        onClick={() => addToWatchlist(coin.id)}
                        disabled={loading}
                      >
                        Add to Watchlist
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !loading ? (
                <div className="emptyState">
                  No coins to show yet. Try searching for something like “bitcoin” or “eth”.
                </div>
              ) : null}
            </div>

            <div className="card panel panel-watchlist">
              <div className="section-header-row">
                <div className="sectionTitle">Watchlist</div>
                <div className="sortRow">
                  <select
                    className="input sortSelect"
                    value={watchlistSort}
                    onChange={(e) => setWatchlistSort(e.target.value)}
                    disabled={loading || !watchlist.length}
                  >
                    <option value="name">Name</option>
                    <option value="price">Price</option>
                    <option value="change">24h change</option>
                  </select>
                  <button
                    type="button"
                    className="button secondary sortDirectionButton"
                    onClick={() =>
                      setWatchlistSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                    }
                    disabled={loading || !watchlist.length}
                  >
                    {watchlistSortDirection === 'asc' ? '↑' : '↓'}
                  </button>
                </div>
              </div>

              <div className="chipGroup">
                <button
                  type="button"
                  className={`chip ${watchlistFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setWatchlistFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`chip ${watchlistFilter === 'alerts' ? 'is-active' : ''}`}
                  onClick={() => setWatchlistFilter('alerts')}
                >
                  With alerts
                </button>
                <button
                  type="button"
                  className={`chip ${watchlistFilter === 'triggered' ? 'is-active' : ''}`}
                  onClick={() => setWatchlistFilter('triggered')}
                >
                  Triggered alerts
                </button>
              </div>

              {filteredAndSortedWatchlist.length ? (
                <ul className="list">
                  {filteredAndSortedWatchlist.map((item) => (
                    <li key={item.id} className="item column">
                      <div className="watchRow">
                        <div>
                          <div className="title">
                            {item.name} <span className="muted">({item.symbol})</span>
                          </div>
                          <div className="small">
                            {formatUsd(item.price_usd)}
                            <span className={`change ${changeClass(item.usd_24h_change)}`}>
                              {formatPct(item.usd_24h_change)}
                            </span>
                          </div>
                        </div>

                        <div className="actions">
                          <button
                            className="button secondary"
                            type="button"
                            onClick={() => {
                              setActiveAlertItemId(item.id)
                              setAlertDirection('above')
                              setAlertTargetUsd('')
                            }}
                            disabled={loading}
                          >
                            New Alert
                          </button>
                          <button
                            className="button secondary"
                            type="button"
                            onClick={() => removeFromWatchlist(item.id)}
                            disabled={loading}
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      {activeAlertItemId === item.id ? (
                        <div className="alertForm">
                          <select
                            className="input"
                            value={alertDirection}
                            onChange={(e) => setAlertDirection(e.target.value)}
                            disabled={loading}
                          >
                            <option value="above">Above</option>
                            <option value="below">Below</option>
                          </select>
                          <input
                            className="input"
                            placeholder="Target USD (e.g., 70000)"
                            value={alertTargetUsd}
                            onChange={(e) => setAlertTargetUsd(e.target.value)}
                            disabled={loading}
                          />
                          <button
                            className="button"
                            type="button"
                            onClick={() => saveAlert(item.id)}
                            disabled={loading}
                          >
                            Save
                          </button>
                          <button
                            className="button secondary"
                            type="button"
                            onClick={() => setActiveAlertItemId(null)}
                            disabled={loading}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : null}

                      {item.alerts?.length ? (
                        <div className="alerts">
                          {item.alerts.map((a) => (
                            <div key={a.id} className="alertItem">
                              <div className="small">
                                {a.direction} {formatUsd(a.target_price_usd)}
                                {a.triggered ? <span className="pill">TRIGGERED</span> : null}
                              </div>
                              <button
                                className="button secondary"
                                type="button"
                                onClick={() => deleteAlert(a.id)}
                                disabled={loading}
                              >
                                Delete
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="small">No alerts yet.</div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="emptyState">
                  {watchlist.length
                    ? 'No coins match this filter. Try switching back to “All”.'
                    : 'No coins in your watchlist yet. Add some from Discover.'}
                </div>
              )}
            </div>
          </div>

          {error ? <div className="error-banner">{error}</div> : null}
        </div>
      </div>
    </>
  )
}
