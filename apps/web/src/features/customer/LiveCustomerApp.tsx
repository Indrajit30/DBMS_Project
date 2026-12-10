import { RETURN_REASON_CODES } from "../../../../../backend/src/shared/contracts";
import { useEffect, useRef, useState, type FormEvent } from "react";
import ProductPhoto from "./components/ProductPhoto";
import { categoryLabels, displayProductName } from "./product-media";
import { money, type Product } from "./fixtures/catalog";
import {
  createCustomerApi,
  type ProductSummary,
  type OrderDetail,
  type OrderSummary,
  type CustomerUpdate,
  type Availability,
  type CreateOrderRequest,
} from "./adapters/http";
import "./styles/customer.css";
import "./styles/live.css";
type Page =
  | "catalog"
  | "product"
  | "cart"
  | "checkout"
  | "login"
  | "updates"
  | "orders"
  | "order"
  | "confirmation";
interface Line {
  product: ProductSummary;
  quantity: number;
}
const cents = (decimal: string) => {
  const [whole, fraction = "00"] = decimal.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
};
function illustration(p: ProductSummary): Product {
  const lower = p.name.toLowerCase();
  const art = lower.includes("mouse")
    ? "mouse"
    : lower.includes("keyboard")
      ? "keyboard"
      : lower.includes("headphone")
        ? "headphones"
        : lower.includes("speaker")
          ? "speaker"
          : lower.includes("charger")
            ? "charger"
            : "hub";
  return {
    id: String(p.product_id),
    name: p.name,
    category: p.category,
    priceCents: cents(p.list_price),
    color: {
      mouse: "#ceddca",
      keyboard: "#cddde6",
      headphones: "#d3cce2",
      speaker: "#d8c6bc",
      charger: "#e5dfb9",
      hub: "#ead5bf",
    }[art],
    art,
    description: "",
    stocks: [0, 0, 0],
    tag: "",
  };
}
const readable = (s: string) => s.replaceAll("_", " ");
export default function LiveCustomerApp() {
  const [page, setPage] = useState<Page>("catalog");
  const [catalog, setCatalog] = useState<ProductSummary[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [q, setQ] = useState(""),
    [category, setCategory] = useState(""),
    [sort, setSort] = useState("featured"),
    [priceRange, setPriceRange] = useState("all"),
    [inStock, setInStock] = useState(false);
  const [categories, setCategories] = useState<
    { category: string; product_count: number }[]
  >([]);
  const [resultTotal, setResultTotal] = useState(0),
    [catalogSize, setCatalogSize] = useState(0);
  const params = new URLSearchParams({
    q,
    category,
    sort,
    limit: "24",
    in_stock: String(inStock),
  });
  if (priceRange === "under50") params.set("max_price", "50");
  if (priceRange === "50to100") {
    params.set("min_price", "50");
    params.set("max_price", "100");
  }
  if (priceRange === "over100") params.set("min_price", "100");
  const catalogQuery = params.toString();
  const filterRef = useRef(catalogQuery);
  filterRef.current = catalogQuery;
  const [selected, setSelected] = useState<ProductSummary | null>(null),
    [availability, setAvailability] = useState<Availability | null>(null),
    [quantity, setQuantity] = useState(1);
  const [updates, setUpdates] = useState<CustomerUpdate[]>([]);
  const [compared, setCompared] = useState<ProductSummary[]>([]);
  const [related, setRelated] = useState<ProductSummary[]>([]);
  const [cart, setCart] = useState<Line[]>([]),
    [orders, setOrders] = useState<OrderSummary[]>([]),
    [order, setOrder] = useState<OrderDetail | null>(null);
  const [token, setToken] = useState<string | null>(null),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [register, setRegister] = useState(false);
  const [firstName, setFirstName] = useState(""),
    [lastName, setLastName] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState<
    CreateOrderRequest["destination"]
  >({
    name: "",
    line1: "",
    city: "",
    region: "east",
    postal_code: "",
    country_code: "US",
  });
  const [service, setService] = useState<"standard" | "expedited">("standard");
  const [cancelItem, setCancelItem] = useState<number | null>(null),
    [cancelQty, setCancelQty] = useState(1);
  const [returnItem, setReturnItem] = useState<number | null>(null),
    [returnQty, setReturnQty] = useState(1),
    [reason, setReason] = useState("");
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;
  const [api] = useState(() =>
    createCustomerApi(
      () => tokenRef.current,
      () => {
        setToken(null);
        setPage("login");
        setError("Your session expired. Sign in again to continue.");
      },
    ),
  );
  const placementKey = useRef(crypto.randomUUID()),
    cancelKey = useRef(crypto.randomUUID()),
    returnKey = useRef(crypto.randomUUID());
  const actionLock = useRef(false),
    main = useRef<HTMLElement>(null);
  function go(next: Page) {
    setPage(next);
    setError("");
    setNotice("");
    setCancelItem(null);
    setReturnItem(null);
  }
  useEffect(() => {
    main.current?.focus();
    window.scrollTo({ top: 0 });
  }, [page]);
  useEffect(() => {
    let active = true;
    api
      .categories()
      .then((result) => {
        if (active) {
          setCategories(result.data);
          setCatalogSize(result.total);
        }
      })
      .catch(() => {
        /* Product search remains usable if category metadata is temporarily unavailable. */
      });
    return () => {
      active = false;
    };
  }, [api]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setCursor(null);
    const timer = setTimeout(() => {
      setError("");
      api
        .products(catalogQuery, controller.signal)
        .then((r) => {
          if (controller.signal.aborted) return;
          setCatalog(r.data);
          setResultTotal(r.page.total ?? r.data.length);
          setCursor(r.page.next_cursor);
        })
        .catch((e) => {
          if (e.name !== "AbortError") setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [api, catalogQuery]);
  async function action(work: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }
  async function openProduct(p: ProductSummary) {
    go("product");
    setSelected(p);
    setAvailability(null);
    setQuantity(1);
    await action(async () => {
      setRelated([]);
      const [stock, suggestions] = await Promise.all([
        api.availability(p.product_id),
        api
          .products(
            new URLSearchParams({
              category:
                (
                  {
                    input: "workspace",
                    workspace: "input",
                    power: "connectivity",
                    connectivity: "power",
                    audio: "connectivity",
                    storage: "connectivity",
                  } as Record<string, string>
                )[p.category] ?? p.category,
              in_stock: "true",
              limit: "4",
            }).toString(),
          )
          .catch(() => null),
      ]);
      setAvailability(stock);
      setRelated(
        suggestions?.data.filter((item) => item.product_id !== p.product_id) ??
          [],
      );
    });
  }
  async function loadUpdates() {
    if (!token) {
      go("login");
      return;
    }
    go("updates");
    await action(async () => {
      setUpdates((await api.updates()).data);
    });
  }
  async function loadHistory() {
    if (!token) {
      go("login");
      return;
    }
    go("orders");
    await action(async () => {
      const result = await api.orders();
      setOrders(result.data);
      setHistoryCursor(result.page.next_cursor);
    });
  }
  async function openOrder(id: number) {
    await action(async () => {
      setOrder(await api.order(id));
      go("order");
    });
  }
  function add() {
    if (!selected) return;
    const existing =
      cart.find((l) => l.product.product_id === selected.product_id)
        ?.quantity ?? 0;
    const available =
      availability?.available_quantity ?? selected.available_quantity;
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      existing + quantity > available
    ) {
      setError("Choose a quantity within the currently shown availability.");
      return;
    }
    setCart((c) =>
      c.some((l) => l.product.product_id === selected.product_id)
        ? c.map((l) =>
            l.product.product_id === selected.product_id
              ? { ...l, quantity: l.quantity + quantity }
              : l,
          )
        : [...c, { product: selected, quantity }],
    );
    placementKey.current = crypto.randomUUID();
    setNotice(
      "Added to your bag. Availability will be rechecked at order placement.",
    );
  }
  async function login(e: FormEvent) {
    e.preventDefault();
    await action(async () => {
      const result = register
        ? await api.register({
            email,
            password,
            first_name: firstName,
            last_name: lastName,
            region: destination.region,
          })
        : await api.login(email, password);
      if (result.user.role !== "customer")
        throw new Error("Use a customer account for this shopping module.");
      tokenRef.current = result.access_token;
      setToken(result.access_token);
      setPassword("");
      go(cart.length ? "checkout" : "orders");
      if (!cart.length) {
        const r = await api.orders();
        setOrders(r.data);
        setHistoryCursor(r.page.next_cursor);
      }
    });
  }
  async function place(e: FormEvent) {
    e.preventDefault();
    await action(async () => {
      const result = await api.place(
        {
          destination,
          service_level: service,
          items: cart.map((l) => ({
            product_id: l.product.product_id,
            quantity: l.quantity,
          })),
        },
        placementKey.current,
      );
      setOrder(result);
      setCart([]);
      placementKey.current = crypto.randomUUID();
      go("confirmation");
    });
  }
  async function cancel(e: FormEvent) {
    e.preventDefault();
    if (!order || !cancelItem) return;
    await action(async () => {
      const result = await api.cancel(
        order.order_id,
        { items: [{ order_item_id: cancelItem, quantity: cancelQty }] },
        cancelKey.current,
      );
      setOrder(result);
      setCancelItem(null);
      setNotice("Unshipped quantities canceled. Reservations were released.");
    });
  }
  async function requestReturn(e: FormEvent) {
    e.preventDefault();
    if (!order || !returnItem) return;
    await action(async () => {
      const result = await api.returnItems(
        {
          items: [
            { shipment_item_id: returnItem, quantity: returnQty, reason },
          ],
        },
        returnKey.current,
      );
      setOrder(await api.order(order.order_id));
      setReturnItem(null);
      setNotice(
        `Return ${result.rma_code} requested. Warehouse authorization, receipt and inspection happen separately.`,
      );
    });
  }
  const total = cart.reduce(
    (n, l) => n + cents(l.product.list_price) * l.quantity,
    0,
  );
  const planned =
    order?.allocations.filter(
      (a) => a.allocated_quantity > a.shipped_quantity + a.released_quantity,
    ) ?? [];
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className="announcement">
        Every quantity, accounted for{" "}
        <span>
          Fictional retailer · Payments and shipping events are simulated
        </span>
      </div>
      <header className="header">
        <button className="brand" onClick={() => go("catalog")}>
          fieldwork.
        </button>
        <nav aria-label="Main navigation">
          <button onClick={() => go("catalog")}>Shop essentials</button>
          <button onClick={loadHistory} disabled={busy}>
            My orders
          </button>
          {token && (
            <button onClick={loadUpdates} disabled={busy}>
              Order updates
            </button>
          )}
        </nav>
        <div className="live-account">
          {token ? (
            <button
              onClick={() =>
                action(async () => {
                  await api.logout();
                  tokenRef.current = null;
                  setToken(null);
                  setOrders([]);
                  setUpdates([]);
                  setOrder(null);
                  go("catalog");
                })
              }
            >
              Sign out
            </button>
          ) : (
            <button onClick={() => go("login")}>Sign in</button>
          )}
          <button className="bag" onClick={() => go("cart")}>
            Bag <span>{cart.reduce((n, l) => n + l.quantity, 0)}</span>
          </button>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="notice">
            {notice}
          </div>
        )}
        {page === "catalog" && (
          <section className="collection">
            <div className="store-hero">
              <div className="store-hero-copy">
                <div className="eyebrow">
                  THOUGHTFUL TOOLS. EVERYDAY POSSIBILITIES.
                </div>
                <h1>
                  A little better,
                  <br />
                  <em>every day.</em>
                </h1>
                <p>
                  Find your focus. Clear your desk. Discover the small
                  essentials that make your everyday work.
                </p>
                <button
                  className="primary"
                  onClick={() =>
                    document
                      .getElementById("store-results")
                      ?.scrollIntoView({ behavior: "smooth" })
                  }
                >
                  Explore the collection <span aria-hidden="true">↗</span>
                </button>
                <div className="store-promise">
                  <span>Three warehouses</span>
                  <span>Stock checked at checkout</span>
                </div>
              </div>
              <div className="store-hero-image">
                <img
                  src="/images/store-hero.webp"
                  alt="A thoughtfully arranged desk with a keyboard, mouse, headphones and connectivity essentials"
                  fetchPriority="high"
                />
                <span>EVERYDAY, CONSIDERED.</span>
              </div>
            </div>
            <div className="store-section-heading" id="store-results">
              <div>
                <div className="eyebrow">THE COLLECTION</div>
                <h2>Find your everyday essential.</h2>
              </div>
              <p>
                {catalogSize
                  ? `${catalogSize} fictional products`
                  : "A fictional sample collection"}{" "}
                · {categories.length || ""} collections
              </p>
            </div>
            <div className="category-pills" aria-label="Shop by category">
              <button
                aria-pressed={category === ""}
                onClick={() => setCategory("")}
              >
                Everything <small>{catalogSize || ""}</small>
              </button>
              {categories.map((c) => (
                <button
                  key={c.category}
                  aria-pressed={category === c.category}
                  onClick={() => setCategory(c.category)}
                >
                  {categoryLabels[c.category] || c.category}
                  <small>{c.product_count}</small>
                </button>
              ))}
            </div>
            <div className="catalog-controls">
              <label className="search">
                Search
                <input
                  aria-label="Search products"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Product name or SKU"
                />
              </label>
              <label>
                Category{" "}
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.category} value={c.category}>
                      {categoryLabels[c.category] || c.category}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Price{" "}
                <select
                  aria-label="Price range"
                  value={priceRange}
                  onChange={(e) => setPriceRange(e.target.value)}
                >
                  <option value="all">Any price</option>
                  <option value="under50">Up to $50</option>
                  <option value="50to100">$50–$100</option>
                  <option value="over100">$100 and up</option>
                </select>
              </label>
              <label className="stock-toggle">
                <input
                  type="checkbox"
                  checked={inStock}
                  onChange={(e) => setInStock(e.target.checked)}
                />{" "}
                In stock only
              </label>
              <label>
                Sort{" "}
                <select
                  aria-label="Sort products"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="featured">Featured</option>
                  <option value="price_asc">Price: low to high</option>
                  <option value="price_desc">Price: high to low</option>
                </select>
              </label>
            </div>
            <div className="catalog-summary" aria-live="polite">
              <span>
                {loading
                  ? "Finding your essentials…"
                  : `${resultTotal} products${category ? ` in ${categoryLabels[category] || category}` : ""}`}
              </span>
              {(q || category || inStock || priceRange !== "all") && (
                <button
                  className="text-button"
                  onClick={() => {
                    setQ("");
                    setCategory("");
                    setPriceRange("all");
                    setInStock(false);
                  }}
                >
                  Clear filters
                </button>
              )}
              <small>
                Images illustrate product families; sample variants may differ.
              </small>
            </div>
            {loading ? (
              <div className="empty" role="status">
                Loading products…
              </div>
            ) : !catalog.length ? (
              <div className="empty">
                <h2>
                  {error
                    ? "The catalog is unavailable."
                    : "No products match your search."}
                </h2>
                <p>
                  {error
                    ? "Check that the backend is running, then retry."
                    : "Try a broader search or clear your filters."}
                </p>
                <button
                  className="secondary"
                  onClick={() => {
                    setQ("");
                    setCategory("");
                    setSort("featured");
                    setPriceRange("all");
                    setInStock(false);
                    action(async () => {
                      const r = await api.products("limit=24");
                      setCatalog(r.data);
                      setCursor(r.page.next_cursor);
                    });
                  }}
                >
                  Reload collection
                </button>
              </div>
            ) : (
              <div className="product-grid">
                {catalog.map((p) => (
                  <article className="discovery-card" key={p.product_id}>
                    <button
                      data-testid={`product-${p.product_id}`}
                      className="product-card"
                      disabled={busy}
                      onClick={() => openProduct(p)}
                    >
                      <ProductPhoto
                        key={p.product_id}
                        product={illustration(p)}
                      />
                      <div className="product-category">
                        {categoryLabels[p.category] || p.category}
                      </div>
                      <div className="product-title">
                        <h3>{displayProductName(p.name)}</h3>
                        <span>{money(cents(p.list_price))}</span>
                      </div>
                      <p>{p.sku}</p>
                      <span
                        className={
                          p.available_quantity ? "availability" : "sold-out"
                        }
                      >
                        {p.available_quantity
                          ? `${p.available_quantity} available`
                          : "Currently unavailable"}
                      </span>
                    </button>
                    <button
                      className="compare-toggle"
                      aria-pressed={compared.some(
                        (item) => item.product_id === p.product_id,
                      )}
                      disabled={
                        !compared.some(
                          (item) => item.product_id === p.product_id,
                        ) && compared.length >= 3
                      }
                      onClick={() =>
                        setCompared((items) =>
                          items.some((item) => item.product_id === p.product_id)
                            ? items.filter(
                                (item) => item.product_id !== p.product_id,
                              )
                            : [...items, p],
                        )
                      }
                    >
                      {compared.some((item) => item.product_id === p.product_id)
                        ? "Remove comparison"
                        : "Compare product"}
                    </button>
                  </article>
                ))}
              </div>
            )}
            {compared.length > 0 && (
              <section className="comparison-panel">
                <div className="row">
                  <h2>Compare your shortlist ({compared.length}/3)</h2>
                  <button
                    className="text-button"
                    onClick={() => setCompared([])}
                  >
                    Clear comparison
                  </button>
                </div>
                <p className="small">
                  Compare recorded price and availability. Stock is rechecked at
                  checkout.
                </p>
                <div className="comparison-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        {compared.map((p) => (
                          <th key={p.product_id}>
                            {displayProductName(p.name)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th>Category</th>
                        {compared.map((p) => (
                          <td key={p.product_id}>
                            {categoryLabels[p.category] || p.category}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <th>Price</th>
                        {compared.map((p) => (
                          <td key={p.product_id}>
                            {money(cents(p.list_price))}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <th>Available units</th>
                        {compared.map((p) => (
                          <td key={p.product_id}>{p.available_quantity}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>SKU</th>
                        {compared.map((p) => (
                          <td key={p.product_id}>{p.sku}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>Explore</th>
                        {compared.map((p) => (
                          <td key={p.product_id}>
                            <button
                              className="secondary"
                              onClick={() => openProduct(p)}
                            >
                              View {displayProductName(p.name)}
                            </button>
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            {cursor && (
              <button
                className="secondary more"
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    const filter = catalogQuery;
                    const query = new URLSearchParams(filter);
                    query.set("cursor", cursor);
                    const r = await api.products(query.toString());
                    if (filterRef.current !== filter) return;
                    setCatalog((c) => [...c, ...r.data]);
                    setResultTotal(r.page.total ?? r.data.length);
                    setCursor(r.page.next_cursor);
                  })
                }
              >
                Load more products
              </button>
            )}
          </section>
        )}
        {page === "product" && selected && (
          <section className="page-shell">
            <button className="text-button" onClick={() => go("catalog")}>
              Shop / {categoryLabels[selected.category] || selected.category}
            </button>
            <div className="detail-grid">
              <ProductPhoto
                key={selected.product_id}
                product={illustration(selected)}
                large
              />
              <div className="detail-copy">
                <div className="eyebrow">{selected.sku}</div>
                <h1>{selected.name}</h1>
                <div className="detail-price">
                  {money(cents(selected.list_price))}
                </div>
                <p>
                  Current availability across eligible active warehouses. Your
                  cart does not reserve inventory.
                </p>
                <div className="stock-box">
                  <strong>
                    {availability
                      ? `${availability.available_quantity} units available`
                      : "Checking availability…"}
                  </strong>
                  {availability?.warehouses.map((w) => (
                    <div className="stock-row" key={w.warehouse_id}>
                      <span>{w.name}</span>
                      <b>{w.available_quantity} available</b>
                    </div>
                  ))}
                  {availability && (
                    <small>
                      As of {new Date(availability.as_of).toLocaleString()}.
                      Rechecked when you order.
                    </small>
                  )}
                </div>
                <label className="quantity-label">
                  Quantity
                  <input
                    type="number"
                    min="1"
                    max={availability?.available_quantity || 1}
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                  />
                </label>
                <button
                  className="primary full"
                  disabled={busy || !availability?.available_quantity}
                  onClick={add}
                >
                  Add to bag
                </button>
                {notice && (
                  <button
                    className="secondary full more"
                    onClick={() => go("cart")}
                  >
                    View bag
                  </button>
                )}
                <p className="small more">
                  AI-generated imagery illustrates this fictional product
                  family. Sample variants may differ; no manufacturer
                  specifications are claimed.
                </p>
              </div>
            </div>
            {related.length > 0 && (
              <section className="related-products">
                <div className="eyebrow">BUILD YOUR SETUP</div>
                <h2>Explore complementary essentials</h2>
                <p>
                  In-stock products from a related category. Check compatibility
                  for your own devices.
                </p>
                <div className="product-grid">
                  {related.map((p) => (
                    <button
                      key={p.product_id}
                      className="product-card"
                      disabled={busy}
                      onClick={() => openProduct(p)}
                    >
                      <ProductPhoto product={illustration(p)} />
                      <h3>{displayProductName(p.name)}</h3>
                      <p>
                        {money(cents(p.list_price))} · {p.available_quantity}{" "}
                        available
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </section>
        )}
        {(page === "cart" || page === "checkout") && (
          <section className="page-shell">
            <div className="eyebrow">YOUR FIELDWORK</div>
            <h1>
              {page === "cart"
                ? "Your everyday, collected."
                : "Where should we send it?"}
            </h1>
            {!cart.length ? (
              <div className="empty">
                <h2>Your bag is empty.</h2>
                <button className="primary" onClick={() => go("catalog")}>
                  Explore essentials
                </button>
              </div>
            ) : (
              <div className="checkout-grid">
                <div>
                  {page === "cart" ? (
                    cart.map((l) => (
                      <div className="cart-line" key={l.product.product_id}>
                        <ProductPhoto
                          key={l.product.product_id}
                          product={illustration(l.product)}
                        />
                        <div>
                          <h3>{l.product.name}</h3>
                          <p>
                            {money(cents(l.product.list_price))} each ·
                            Indicative price
                          </p>
                          <label>
                            Quantity{" "}
                            <input
                              aria-label={`Quantity for ${l.product.name}`}
                              type="number"
                              min="1"
                              max="1000000"
                              value={l.quantity}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (
                                  Number.isSafeInteger(n) &&
                                  n > 0 &&
                                  n <= 1000000
                                ) {
                                  setCart((c) =>
                                    c.map((x) =>
                                      x.product.product_id ===
                                      l.product.product_id
                                        ? { ...x, quantity: n }
                                        : x,
                                    ),
                                  );
                                  placementKey.current = crypto.randomUUID();
                                }
                              }}
                            />
                          </label>
                          <button
                            className="text-button"
                            onClick={() => {
                              setCart((c) => c.filter((x) => x !== l));
                              placementKey.current = crypto.randomUUID();
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <form
                      id="live-checkout"
                      className="form-panel"
                      onSubmit={place}
                    >
                      <h2>Delivery details</h2>
                      {(
                        [
                          "name",
                          "line1",
                          "line2",
                          "city",
                          "postal_code",
                        ] as const
                      ).map((field) => (
                        <label key={field}>
                          {
                            {
                              name: "Recipient name",
                              line1: "Address line 1",
                              line2: "Address line 2 (optional)",
                              city: "City",
                              postal_code: "Postal code",
                            }[field]
                          }
                          <input
                            required={field !== "line2"}
                            maxLength={
                              field === "postal_code"
                                ? 20
                                : field === "city"
                                  ? 100
                                  : field === "name"
                                    ? 120
                                    : 200
                            }
                            value={destination[field] ?? ""}
                            onChange={(e) => {
                              setDestination((d) => ({
                                ...d,
                                [field]: e.target.value,
                              }));
                              placementKey.current = crypto.randomUUID();
                            }}
                          />
                        </label>
                      ))}
                      <label>
                        Region
                        <select
                          value={destination.region}
                          onChange={(e) => {
                            setDestination((d) => ({
                              ...d,
                              region: e.target.value,
                            }));
                            placementKey.current = crypto.randomUUID();
                          }}
                        >
                          <option value="east">East</option>
                          <option value="central">Central</option>
                          <option value="west">West</option>
                        </select>
                      </label>
                      <label>
                        Service level
                        <select
                          value={service}
                          onChange={(e) => {
                            setService(e.target.value as typeof service);
                            placementKey.current = crypto.randomUUID();
                          }}
                        >
                          <option value="standard">Standard</option>
                          <option value="expedited">Expedited</option>
                        </select>
                      </label>
                      <div className="stock-box">
                        <strong>
                          United States delivery · Simulated payment
                        </strong>
                        <p>
                          This is a demo checkout. No real payment, tax or
                          shipping charge is collected. Shipment updates are
                          simulated.
                        </p>
                      </div>
                    </form>
                  )}
                </div>
                <aside className="summary">
                  <h2>Your bag</h2>
                  {cart.map((l) => (
                    <div className="summary-row" key={l.product.product_id}>
                      <span>
                        {l.product.name} × {l.quantity}
                      </span>
                      <span>
                        {money(cents(l.product.list_price) * l.quantity)}
                      </span>
                    </div>
                  ))}
                  <div className="summary-total">
                    <span>Merchandise estimate</span>
                    <span>{money(total)}</span>
                  </div>
                  {page === "cart" ? (
                    <button
                      key="live-next"
                      type="button"
                      className="primary full"
                      onClick={(e) => {
                        e.preventDefault();
                        go(token ? "checkout" : "login");
                      }}
                    >
                      Continue to checkout
                    </button>
                  ) : (
                    <button
                      key="live-place"
                      form="live-checkout"
                      type="submit"
                      className="primary full"
                      disabled={busy}
                    >
                      {busy
                        ? "Reserving all items…"
                        : "Place order · Simulated payment"}
                    </button>
                  )}
                  <p className="small more">
                    Final purchase prices and allocations are confirmed by the
                    server. Stock shortages leave your bag intact.
                  </p>
                </aside>
              </div>
            )}
          </section>
        )}
        {page === "login" && (
          <section className="page-shell narrow">
            <div className="eyebrow">YOUR ORDERS, YOUR ACCOUNT</div>
            <h1>{register ? "Make yourself at home." : "Welcome back."}</h1>
            <p>
              Sign in to view your orders, track deliveries and request returns.
            </p>
            <form className="form-panel" onSubmit={login}>
              {register && (
                <>
                  <label>
                    First name
                    <input
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                    />
                  </label>
                </>
              )}
              <label>
                Email
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  autoComplete={register ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button className="primary" type="submit" disabled={busy}>
                {busy
                  ? "Connecting…"
                  : register
                    ? "Create customer account"
                    : "Sign in"}
              </button>
              <button
                type="button"
                className="text-button more"
                onClick={() => setRegister((r) => !r)}
              >
                {register
                  ? "Use an existing account"
                  : "Create a customer account"}
              </button>
            </form>
            <p className="small more">
              Use the supplied demo account or register with fictional details.
            </p>
          </section>
        )}
        {page === "updates" && (
          <section className="page-shell">
            <div className="eyebrow">YOUR ACTIVITY INBOX</div>
            <h1>Every update, together.</h1>
            <p>
              Latest 50 shipment events and current return statuses across your
              100 most recent orders. Carrier events are simulated. No email or
              SMS is sent.
            </p>
            <button className="secondary" onClick={loadUpdates} disabled={busy}>
              Refresh updates
            </button>
            {busy ? (
              <p role="status">Loading updates…</p>
            ) : !updates.length ? (
              <div className="empty">
                <h2>No updates yet.</h2>
                <p>
                  Shipment activity and return requests appear here as your
                  orders progress.
                </p>
              </div>
            ) : (
              <ol className="updates-list">
                {updates.map((u) => (
                  <li key={u.update_id}>
                    <span className="status-pill">{u.kind}</span>
                    <div>
                      <strong>{readable(u.headline)}</strong>
                      <p>
                        Order #{u.order_id} · {u.reference} ·{" "}
                        {new Date(u.occurred_at).toLocaleString()}
                      </p>
                    </div>
                    <button
                      className="secondary"
                      onClick={() => openOrder(u.order_id)}
                    >
                      View order #{u.order_id}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
        {page === "orders" && (
          <section className="page-shell">
            <div className="eyebrow">YOUR FIELDWORK</div>
            <h1>Your orders, in view.</h1>
            {token && email.trim().toLowerCase() === "customer@demo.test" && (
              <div className="notice">
                <strong>Presentation example · Split fulfillment</strong>
                <p>
                  Open the prepared example to see one order allocated across
                  Local East and Local Central.
                </p>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => openOrder(400508)}
                >
                  View order #400508
                </button>
              </div>
            )}
            <div className="notice">
              <strong>Your order updates</strong>
              <p>
                Open an order to see its latest shipment events, cancellations
                and return progress. Updates refresh when you open the order; no
                email or SMS is sent.
              </p>
            </div>
            {busy ? (
              <p role="status">Loading your orders…</p>
            ) : !orders.length ? (
              <div className="empty">
                <h2>No orders yet.</h2>
                <button className="primary" onClick={() => go("catalog")}>
                  Explore essentials
                </button>
              </div>
            ) : (
              orders.map((o) => (
                <button
                  className="order-row"
                  key={o.order_id}
                  onClick={() => openOrder(o.order_id)}
                >
                  <div>
                    <strong>Order #{o.order_id}</strong>
                    <p>
                      {new Date(o.placed_at).toLocaleString()} · {o.quantity}{" "}
                      units
                    </p>
                  </div>
                  <span className="status-pill">{readable(o.status)}</span>
                  <strong>{money(cents(o.total))}</strong>
                  <span>View order</span>
                </button>
              ))
            )}
            {historyCursor && (
              <button
                className="secondary more"
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    const r = await api.orders(historyCursor);
                    setOrders((o) => [...o, ...r.data]);
                    setHistoryCursor(r.page.next_cursor);
                  })
                }
              >
                Load older orders
              </button>
            )}
          </section>
        )}
        {(page === "order" || page === "confirmation") && order && (
          <section className="page-shell">
            <div className="eyebrow">
              ORDER #{order.order_id} / {readable(order.status).toUpperCase()}
            </div>
            <h1>
              {page === "confirmation"
                ? "Every item, reserved."
                : "Your order, in view."}
            </h1>
            <p>
              {order.destination_name} · {order.destination_line1},{" "}
              {order.destination_city} ·{" "}
              {new Date(order.placed_at).toLocaleString()}
            </p>
            <p>
              <strong>
                Purchase-time merchandise total:{" "}
                {money(
                  order.items.reduce(
                    (n, i) => n + cents(i.unit_price) * i.quantity,
                    0,
                  ),
                )}
              </strong>
            </p>
            {page === "confirmation" && (
              <div className="notice">
                Every item in your order is reserved. Fulfillment plans below
                show where it will come from. Tracking appears after warehouse
                fulfillment. No real payment was collected.
              </div>
            )}
            {order.fulfillment && (
              <section className="fulfillment-explainer">
                <div className="eyebrow">HOW YOUR ORDER GETS TO YOU</div>
                <h2>
                  {order.fulfillment.estimates.length > 1
                    ? "One order, separate packages"
                    : "Your fulfillment plan"}
                </h2>
                <p>{order.fulfillment.explanation}</p>
                <p className="small">
                  Planning estimates assume one calendar day to prepare plus
                  regional transit. They are simulated, may change, and are not
                  carrier promises. Original planning dates can be past due
                  until staff fulfill the order.
                </p>
                <div className="shipment-grid">
                  {order.fulfillment.estimates.map((e) => (
                    <div key={e.warehouse_id}>
                      <strong>{e.warehouse_name}</strong>
                      <p>
                        Planning arrival:{" "}
                        {new Date(e.estimated_arrival).toLocaleDateString()}
                      </p>
                      <p className="small">
                        Illustrative shipping cost:{" "}
                        {money(e.illustrative_cost_cents)} · Not charged
                        {!e.regional_match &&
                          " · Conservative estimate for an unknown region"}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {planned.length > 0 && (
              <>
                <h2 className="more">Reserved fulfillment plans</h2>
                <div className="shipment-grid">
                  {[...new Set(planned.map((a) => a.warehouse_id))].map((w) => (
                    <article className="shipment-card" key={w}>
                      <div className="eyebrow">NOT YET SHIPPED</div>
                      <h2>
                        {
                          planned.find((a) => a.warehouse_id === w)!
                            .warehouse_name
                        }
                      </h2>
                      {planned
                        .filter((a) => a.warehouse_id === w)
                        .map((a) => (
                          <div className="manage-line" key={a.allocation_id}>
                            <strong>
                              {
                                order.items.find(
                                  (i) => i.product_id === a.product_id,
                                )?.name
                              }
                            </strong>
                            <p>
                              {a.allocated_quantity -
                                a.shipped_quantity -
                                a.released_quantity}{" "}
                              reserved · Lot {a.lot_code}
                            </p>
                          </div>
                        ))}
                    </article>
                  ))}
                </div>
              </>
            )}
            <h2 className="more">Shipment tracking</h2>
            {!order.shipments.length ? (
              <p>
                No shipments have been created yet. Tracking appears when the
                warehouse team records fulfillment.
              </p>
            ) : (
              <div className="shipment-grid">
                {order.shipments.map((s) => (
                  <article className="shipment-card" key={s.shipment_id}>
                    <div className="eyebrow">SHIPMENT #{s.shipment_id}</div>
                    <h2>{s.warehouse_name}</h2>
                    <span className="status-pill">{readable(s.status)}</span>
                    {s.tracking_code && (
                      <p className="more">
                        Tracking code: {s.tracking_code} · Simulated carrier
                      </p>
                    )}
                    {s.eta &&
                      !["delivered", "cancelled"].includes(s.status) && (
                        <p className="more">
                          Estimated arrival:{" "}
                          {new Date(s.eta).toLocaleDateString()} · Simulated
                        </p>
                      )}
                    {s.delivered_at && (
                      <p className="more">
                        Delivered: {new Date(s.delivered_at).toLocaleString()}
                      </p>
                    )}
                    {s.items.map((i) => (
                      <div className="manage-line" key={i.shipment_item_id}>
                        <strong>
                          {
                            order.items.find(
                              (l) => l.order_item_id === i.order_item_id,
                            )?.name
                          }
                        </strong>
                        <p>
                          {i.shipped_quantity > 0
                            ? `${i.shipped_quantity} shipped`
                            : s.status === "cancelled"
                              ? `${i.quantity} in canceled pack · Not shipped`
                              : `${i.quantity} packed · Not shipped`}{" "}
                          · Lot {i.lot_code}
                        </p>
                        {i.returnable_quantity > 0 && (
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() => {
                              setReturnItem(i.shipment_item_id);
                              setReturnQty(1);
                              setReason("");
                              returnKey.current = crypto.randomUUID();
                            }}
                          >
                            Return delivered units ({i.returnable_quantity})
                          </button>
                        )}
                      </div>
                    ))}
                    <ol className="timeline">
                      {s.events.map((e, i) => (
                        <li className="done" key={i}>
                          <strong>{readable(e.event_type)}</strong>
                          <span>
                            {new Date(e.occurred_at).toLocaleString()} ·
                            Simulated
                          </span>
                        </li>
                      ))}
                    </ol>
                  </article>
                ))}
              </div>
            )}
            <div className="management">
              <div>
                <h2>Manage your quantities</h2>
                {order.items.map((i) => (
                  <div className="manage-line" key={i.order_item_id}>
                    <strong>{i.name}</strong>
                    <p>
                      {i.quantity} ordered · {i.shipped_quantity} shipped ·{" "}
                      {i.delivered_quantity} delivered · {i.cancelled_quantity}{" "}
                      canceled
                    </p>
                    <p>{money(cents(i.unit_price))} per unit at purchase</p>
                    {i.cancellable_quantity > 0 && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => {
                          setCancelItem(i.order_item_id);
                          setCancelQty(1);
                          cancelKey.current = crypto.randomUUID();
                        }}
                      >
                        Cancel unshipped units ({i.cancellable_quantity})
                      </button>
                    )}
                  </div>
                ))}
                {cancelItem && (
                  <form className="form-panel" onSubmit={cancel}>
                    <label>
                      Quantity to cancel
                      <input
                        type="number"
                        required
                        min="1"
                        max={
                          order.items.find(
                            (i) => i.order_item_id === cancelItem,
                          )!.cancellable_quantity
                        }
                        value={cancelQty}
                        onChange={(e) => {
                          setCancelQty(Number(e.target.value));
                          cancelKey.current = crypto.randomUUID();
                        }}
                      />
                    </label>
                    <button type="submit" className="primary" disabled={busy}>
                      Confirm cancellation
                    </button>
                    <button
                      type="button"
                      className="text-button more"
                      onClick={() => setCancelItem(null)}
                    >
                      Keep items
                    </button>
                  </form>
                )}
              </div>
              <aside>
                <h2>Return requests</h2>
                <p className="small">
                  Eligible delivered items may be returned within{" "}
                  {order.return_window_days} days of delivery.
                </p>
                {order.returns.length ? (
                  order.returns.map((r) => (
                    <div className="manage-line" key={r.return_id}>
                      <strong>{r.rma_code}</strong>
                      <p className="small">
                        {["requested", "authorized", "in_transit"].includes(
                          r.status,
                        )
                          ? "Next: the warehouse must receive your items before inspection."
                          : r.status === "received"
                            ? "Received at the warehouse. Inspection is next."
                            : ["inspected", "closed"].includes(r.status)
                              ? "Inspection is complete. No real refund or payment is processed in this demo."
                              : "This request was rejected. Review its status with the team."}
                      </p>
                      <p>
                        {readable(r.status)} ·{" "}
                        {r.items.reduce(
                          (n, i) =>
                            n + (i.requested_quantity ?? i.quantity ?? 0),
                          0,
                        )}{" "}
                        units
                      </p>
                    </div>
                  ))
                ) : (
                  <p>
                    No return requests. Delivered shipment items show an
                    eligible return action above.
                  </p>
                )}
                {returnItem && (
                  <form className="form-panel" onSubmit={requestReturn}>
                    <label>
                      Return quantity
                      <input
                        type="number"
                        required
                        min="1"
                        max={
                          order.shipments
                            .flatMap((s) => s.items)
                            .find((i) => i.shipment_item_id === returnItem)!
                            .returnable_quantity
                        }
                        value={returnQty}
                        onChange={(e) => {
                          setReturnQty(Number(e.target.value));
                          returnKey.current = crypto.randomUUID();
                        }}
                      />
                    </label>
                    <label>
                      Reason
                      <select
                        aria-label="Reason"
                        required
                        value={reason}
                        onChange={(e) => {
                          setReason(e.target.value);
                          returnKey.current = crypto.randomUUID();
                        }}
                      >
                        <option value="">Choose a reason</option>
                        {RETURN_REASON_CODES.map((code) => (
                          <option key={code} value={code}>
                            {readable(code)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="small">
                      A request does not receive, inspect, restock, refund or
                      replace an item.
                    </p>
                    <button type="submit" className="primary" disabled={busy}>
                      Submit return request
                    </button>
                    <button
                      type="button"
                      className="text-button more"
                      onClick={() => setReturnItem(null)}
                    >
                      Keep item
                    </button>
                  </form>
                )}
              </aside>
            </div>
            <button
              className="secondary more"
              disabled={busy}
              onClick={() => openOrder(order.order_id)}
            >
              Refresh order & tracking
            </button>
          </section>
        )}
      </main>
      <footer>
        <div>
          <span className="footer-brand">fieldwork.</span>
          <p>One order. Every quantity accounted for.</p>
        </div>
        <p>
          Fictional products · Original illustrative imagery
          <br />
          Payments and carrier events are simulated.
        </p>
        <a href="/">Application home</a>
      </footer>
    </>
  );
}
