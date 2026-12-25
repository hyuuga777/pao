import React, { useEffect, useRef, useState } from 'react';
import { initKumoScene, KumoController } from './kumo/kumoScene';

type CupSize = 'S' | 'M' | 'L';

const SIZE_PRICES: Record<CupSize, number> = {
  S: 5.49,
  M: 6.49,
  L: 7.49,
};

interface CartItem {
  size: CupSize;
  qty: number;
  price: number;
}

const PROP_REST_TRANSFORMS: Record<string, string> = {
  c1: 'rotate(-8deg)',
  c2: 'rotate(14deg)',
  c3: 'rotate(-6deg) scaleY(0.92)',
  c4: 'rotate(-24deg)',
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<KumoController | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const ribbonTextPathRef = useRef<SVGTextPathElement | null>(null);

  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  const [thumb1Url, setThumb1Url] = useState<string | null>(null);
  const [activeThumb, setActiveThumb] = useState<0 | 1>(0);
  const [size, setSize] = useState<CupSize>('M');
  const [qty, setQty] = useState<number>(2);
  const [cartCount, setCartCount] = useState<number>(3);
  const [cartItems, setCartItems] = useState<CartItem[]>([
    { size: 'M', qty: 2, price: 6.49 },
    { size: 'L', qty: 1, price: 7.49 },
  ]);
  const [cartOpen, setCartOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2600);
  };

  // Run Web Animations API opening choreography once GLB is ready
  const runOpeningAnimation = () => {
    const hero = heroRef.current;
    if (!hero || reducedMotion) return;

    // 0 -> 0.48s: Hero stagefade blur-in
    const heroAnim = hero.animate(
      [
        { opacity: 0, filter: 'blur(24px)' },
        { opacity: 1, filter: 'blur(0px)' },
      ],
      { duration: 480, easing: 'ease-out', fill: 'forwards' },
    );
    heroAnim.onfinish = () => {
      hero.classList.remove('stagefade');
      hero.style.opacity = '1';
      hero.style.filter = 'none';
      heroAnim.cancel();
    };

    // 0.35 -> 0.80s: UI fade targets
    hero.querySelectorAll<HTMLElement>('.intro-fade-target').forEach((el) => {
      const a = el.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: 350,
        duration: 450,
        easing: 'ease-out',
        fill: 'forwards',
      });
      a.onfinish = () => {
        el.style.opacity = '1';
        el.classList.remove('intro-fade-target');
        a.cancel();
      };
    });

    // 0.70 -> 1.25s: Four floating props overshoot pop
    hero.querySelectorAll<HTMLElement>('.intro-prop-target').forEach((el) => {
      const key = el.dataset.prop || 'c1';
      const rest = PROP_REST_TRANSFORMS[key] || '';
      const opAnim = el.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: 700,
        duration: 400,
        easing: 'ease-out',
        fill: 'forwards',
      });
      const scAnim = el.animate(
        [
          { transform: `${rest} scale(0.6)` },
          { transform: `${rest} scale(1)` },
        ],
        {
          delay: 700,
          duration: 550,
          easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
          fill: 'forwards',
        },
      );
      scAnim.onfinish = () => {
        el.style.opacity = '1';
        el.style.transform = rest;
        el.classList.remove('intro-prop-target');
        opAnim.cancel();
        scAnim.cancel();
      };
    });

    // 1.15 -> 1.65s: Price slides up 40u and fades in
    const priceEl = hero.querySelector<HTMLElement>('.kumo-price');
    if (priceEl) {
      const pAnim = priceEl.animate(
        [
          { opacity: 0, transform: 'translate(-50%, calc(-50% + 40 * var(--u)))' },
          { opacity: 1, transform: 'translate(-50%, -50%)' },
        ],
        {
          delay: 1150,
          duration: 500,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        },
      );
      pAnim.onfinish = () => {
        priceEl.style.opacity = '1';
        priceEl.style.transform = 'translate(-50%, -50%)';
        priceEl.classList.remove('intro-slide-target');
        pAnim.cancel();
      };
    }

    // 1.25 -> 1.75s: Stepper same as price, 0.1s later
    const stepEl = hero.querySelector<HTMLElement>('.kumo-stepper');
    if (stepEl) {
      const sAnim = stepEl.animate(
        [
          { opacity: 0, transform: 'translate(-50%, calc(-50% + 40 * var(--u)))' },
          { opacity: 1, transform: 'translate(-50%, -50%)' },
        ],
        {
          delay: 1250,
          duration: 500,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        },
      );
      sAnim.onfinish = () => {
        stepEl.style.opacity = '1';
        stepEl.style.transform = 'translate(-50%, -50%)';
        stepEl.classList.remove('intro-slide-target');
        sAnim.cancel();
      };
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctrl = initKumoScene({
      canvas,
      sectionIds: ['hero', 's2', 's3', 's4'],
      reducedMotion,
      ribbonTextPath: ribbonTextPathRef.current,
      onReady: runOpeningAnimation,
      onThumbnailReady: (dataUrl) => setThumb1Url(dataUrl),
    });
    controllerRef.current = ctrl;

    // IntersectionObserver for section text reveals (once, 45% visible)
    const copyBlocks = Array.from(document.querySelectorAll<HTMLElement>('.kumo-copy'));
    let observer: IntersectionObserver | null = null;

    if (reducedMotion) {
      copyBlocks.forEach((el) => el.classList.add('is-visible'));
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              observer?.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.45 },
      );
      copyBlocks.forEach((el) => observer?.observe(el));
    }

    return () => {
      observer?.disconnect();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, [reducedMotion]);

  const scrollTo = (selector: string) => (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    controllerRef.current?.scrollToSection(selector);
  };

  const handleAddToCart = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const unitPrice = SIZE_PRICES[size];
    setCartCount((c) => c + qty);
    setCartItems((prev) => {
      const idx = prev.findIndex((item) => item.size === size);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + qty };
        return next;
      }
      return [...prev, { size, qty, price: unitPrice }];
    });
    showToast(`Added ${qty} × Kumo Latte (${size}) to bag`);
  };

  const updateCartItemQty = (sizeKey: CupSize, delta: number) => {
    setCartItems((prev) => {
      const next = prev
        .map((it) => (it.size === sizeKey ? { ...it, qty: it.qty + delta } : it))
        .filter((it) => it.qty > 0);
      setCartCount(next.reduce((sum, it) => sum + it.qty, 0));
      return next;
    });
  };

  const subtotal = cartItems.reduce((sum, it) => sum + it.qty * it.price, 0);
  const priceText = `$${SIZE_PRICES[size].toFixed(2)}`;
  const ribbonPhrase = 'sip the cloud with Kumo — '.repeat(5);

  const chipClass = (c: CupSize) => {
    if (size === c) return 'kumo-chip is-active';
    if (c === 'S') return 'kumo-chip is-light';
    return 'kumo-chip';
  };

  return (
    <>
      {/* Fixed 3D WebGL canvas (z-index 6, pointer-events none) */}
      <canvas id="gl" ref={canvasRef} aria-hidden="true" />

      <main>
        {/* SECTION 1: HERO */}
        <section
          id="hero"
          ref={heroRef}
          className={`kumo-section${reducedMotion ? '' : ' stagefade'}`}
          aria-label="Kumo hero"
        >
          {/* Nav (z-index 8) */}
          <nav className={`kumo-nav${reducedMotion ? '' : ' intro-fade-target'}`} aria-label="Primary">
            <a
              href="#hero"
              className="kumo-logo-wrap"
              onClick={scrollTo('#hero')}
              aria-label="Kumo home"
            >
              <span className="logo-font kumo-logo-text">Kumo</span>
              <svg
                className="kumo-swash"
                viewBox="0 0 200 14"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M2 11 C60 3 120 2 198 6 C140 5 70 7 6 13 Z"
                  fill="var(--text)"
                />
              </svg>
            </a>

            <div className="kumo-nav-center">
              <a
                href="#s2"
                className="disp kumo-nav-pill kumo-nav-pill--light"
                onClick={scrollTo('#s2')}
              >
                Products
              </a>
              <a
                href="#s3"
                className="disp kumo-nav-pill kumo-nav-pill--ink"
                onClick={scrollTo('#s3')}
              >
                Collection
              </a>
            </div>

            <div className="kumo-nav-right">
              <button
                type="button"
                className="kumo-shop-pill"
                onClick={() => setCartOpen(true)}
              >
                SHOP
              </button>
              <button
                type="button"
                className="kumo-cart-btn"
                aria-label={`Open shopping bag (${cartCount} items)`}
                onClick={() => setCartOpen(true)}
              >
                <svg
                  className="kumo-cart-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6 7h12l1 13H5L6 7z" />
                  <path d="M9 7a3 3 0 0 1 6 0" />
                </svg>
                <span className="kumo-cart-badge">{cartCount}</span>
              </button>
            </div>
          </nav>

          {/* Vertical headline (z-index 7) */}
          <h1 className={`disp kumo-vhead${reducedMotion ? '' : ' intro-fade-target'}`}>
            Not just
            <br />
            a latte.
          </h1>

          {/* Four floating props (z-index 7) */}
          <div
            className={`kumo-prop kumo-c1${reducedMotion ? '' : ' intro-prop-target'}`}
            data-prop="c1"
            aria-hidden="true"
          />
          <div
            className={`kumo-prop kumo-c2${reducedMotion ? '' : ' intro-prop-target'}`}
            data-prop="c2"
            aria-hidden="true"
          />
          <div
            className={`kumo-prop kumo-c3${reducedMotion ? '' : ' intro-prop-target'}`}
            data-prop="c3"
            aria-hidden="true"
          />
          <div
            className={`kumo-prop kumo-c4${reducedMotion ? '' : ' intro-prop-target'}`}
            data-prop="c4"
            aria-hidden="true"
          />

          {/* Orbit ring (z-index 5, behind 3D cup) */}
          <svg
            className={`kumo-ring${reducedMotion ? '' : ' intro-fade-target'}`}
            viewBox="0 0 900 130"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <ellipse
              cx="450"
              cy="65"
              rx="447"
              ry="62"
              fill="none"
              stroke="rgba(74,27,44,0.55)"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Drag handle (z-index 9) */}
          <button
            type="button"
            className={`kumo-handle${reducedMotion ? '' : ' intro-fade-target'}`}
            aria-label="Drag to rotate Kumo cup"
            onPointerDown={(e) => controllerRef.current?.startDrag(e.nativeEvent)}
          >
            <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path d="M7.5 5.5 3 10l4.5 4.5zM12.5 5.5 17 10l-4.5 4.5z" />
            </svg>
          </button>

          {/* Thumbnails (z-index 7) */}
          <div className={`kumo-thumbs${reducedMotion ? '' : ' intro-fade-target'}`}>
            <button
              type="button"
              className={`kumo-thumb${activeThumb === 0 ? ' is-active' : ''}`}
              aria-label="View 3D cup thumbnail"
              onClick={() => {
                setActiveThumb(0);
                controllerRef.current?.nudge(-1);
              }}
            >
              {thumb1Url ? (
                <img src={thumb1Url} alt="Kumo matcha strawberry latte cup" className="kumo-thumb-img" />
              ) : (
                <div className="w-full h-full bg-[#EDE6D6]" />
              )}
            </button>
            <button
              type="button"
              className={`kumo-thumb${activeThumb === 1 ? ' is-active' : ''}`}
              aria-label="View fresh strawberry thumbnail"
              onClick={() => {
                setActiveThumb(1);
                controllerRef.current?.nudge(1);
              }}
            >
              <div className="kumo-thumb-sprite" aria-hidden="true" />
            </button>
          </div>

          {/* Review (z-index 7) */}
          <p className={`kumo-review${reducedMotion ? '' : ' intro-fade-target'}`}>
            Creamy, dreamy and so pretty. My new daily treat, every single day!
          </p>

          {/* Price (z-index 7) */}
          <div className={`disp kumo-price${reducedMotion ? '' : ' intro-slide-target'}`}>
            {priceText}
          </div>

          {/* Quantity Stepper (z-index 7) */}
          <div
            className={`kumo-stepper${reducedMotion ? '' : ' intro-slide-target'}`}
            role="group"
            aria-label="Quantity selector"
          >
            <button
              type="button"
              className="kumo-step-btn"
              aria-label="Decrease quantity"
              disabled={qty <= 1}
              onClick={() => setQty((q) => Math.max(1, q - 1))}
            >
              −
            </button>
            <span className="kumo-step-val" aria-live="polite">
              {qty}
            </span>
            <button
              type="button"
              className="kumo-step-btn"
              aria-label="Increase quantity"
              disabled={qty >= 9}
              onClick={() => setQty((q) => Math.min(9, q + 1))}
            >
              +
            </button>
          </div>

          {/* Turntable Arrows (z-index 7) */}
          <div className={`kumo-arrows${reducedMotion ? '' : ' intro-fade-target'}`}>
            <button
              type="button"
              className="kumo-arrow kumo-arrow--outline"
              aria-label="Rotate cup left"
              onClick={() => controllerRef.current?.nudge(-1)}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
            </button>
            <button
              type="button"
              className="kumo-arrow kumo-arrow--fill"
              aria-label="Rotate cup right"
              onClick={() => controllerRef.current?.nudge(1)}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </button>
          </div>

          {/* Size Chips (z-index 7) */}
          <div
            className={`kumo-chips${reducedMotion ? '' : ' intro-fade-target'}`}
            role="radiogroup"
            aria-label="Cup size"
          >
            {(['S', 'M', 'L'] as CupSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                role="radio"
                aria-checked={size === sz}
                className={chipClass(sz)}
                onClick={() => setSize(sz)}
              >
                {sz}
              </button>
            ))}
          </div>

          {/* Hero CTA (z-index 7) */}
          <button
            type="button"
            className={`disp kumo-hero-cta${reducedMotion ? '' : ' intro-fade-target'}`}
            onClick={handleAddToCart}
          >
            Sip It
          </button>
        </section>

        {/* SECTION 2 */}
        <section id="s2" className="kumo-section" aria-label="Discover Kumo">
          {/* Flowing curved ribbon marquee (z-index 4) */}
          <svg
            className="kumo-ribbon"
            viewBox="0 0 1440 260"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              id="kumo-ribbon-path"
              d="M-260 70 C 120 30, 380 210, 760 190 S 1300 40, 1700 70"
              stroke="var(--cream)"
              strokeWidth="150"
              fill="none"
            />
            <text
              dy="29"
              className="disp"
              fontSize="82"
              fill="var(--mark)"
            >
              <textPath
                ref={ribbonTextPathRef}
                href="#kumo-ribbon-path"
                startOffset="0px"
              >
                {ribbonPhrase}
              </textPath>
            </text>
          </svg>

          <div className="kumo-copy kumo-copy--s2">
            <h2 className="disp reveal-item">
              Discover the
              <br />
              cloud in
              <br />
              every sip.
            </h2>
            <p className="reveal-item delay-1">
              Velvety matcha, sweet strawberries and ice-cold milk come together
              in a dreamy, cloud-like latte. Light, smooth and so Kumo.
            </p>
            <a
              href="#s3"
              className="disp kumo-btn reveal-item delay-2"
              onClick={scrollTo('#s3')}
            >
              Discover
            </a>
          </div>
        </section>

        {/* SECTION 3 */}
        <section id="s3" className="kumo-section" aria-label="The blend">
          <div className="kumo-copy kumo-copy--s3">
            <h2 className="disp reveal-item">
              A blend that
              <br />
              feels different
            </h2>
            <p className="reveal-item delay-1">
              Ceremonial-grade matcha whipped into a soft cloud and piled over
              real strawberry milk. Two colours, two layers, one perfect sip.
            </p>
            <button
              type="button"
              className="disp kumo-btn reveal-item delay-2"
              onClick={() =>
                showToast('Visit Kumo bars daily in Shibuya, Silver Lake & SoHo')
              }
            >
              Find a Cafe
            </button>
          </div>

          {/* Wave band straddling section 3 / section 4 boundary (z-index 4) */}
          <svg
            className="kumo-wave"
            viewBox="0 0 1440 300"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M-80 150 C 140 60, 330 40, 560 110 S 980 250, 1180 170 S 1420 40, 1540 80"
              stroke="var(--cream)"
              strokeWidth="130"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
        </section>

        {/* SECTION 4 */}
        <section id="s4" className="kumo-section" aria-label="The cup design">
          <div className="kumo-copy kumo-copy--s4">
            <h2 className="disp reveal-item">
              Designed to
              <br />
              be seen. Not
              <br />
              just sipped.
            </h2>
            <p className="reveal-item delay-1">
              A clear cup that shows off every pink and green layer, made to
              look as good in your hand as it tastes on a slow afternoon.
            </p>
            <a
              href="#hero"
              className="disp kumo-btn reveal-item delay-2"
              onClick={scrollTo('#hero')}
            >
              Explore cup
            </a>
          </div>
        </section>
      </main>

      {/* Lightweight toast notification */}
      <div
        className={`kumo-toast${toastMsg ? ' is-open' : ''}`}
        role="status"
        aria-live="polite"
      >
        {toastMsg || ''}
      </div>

      {/* Shopping Bag Drawer */}
      {cartOpen && (
        <div
          className="kumo-drawer-backdrop"
          onClick={() => setCartOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Kumo shopping bag"
        >
          <div className="kumo-drawer" onClick={(e) => e.stopPropagation()}>
            <div>
              <div className="flex items-center justify-between pb-5 border-b border-[#4A1B2C]/15">
                <h3 className="disp text-2xl m-0 text-[#4A1B2C]">Your Bag ({cartCount})</h3>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  aria-label="Close bag"
                  className="w-9 h-9 rounded-full bg-[#4A1B2C] text-white font-bold text-lg cursor-pointer border-none flex items-center justify-center"
                >
                  ×
                </button>
              </div>

              {cartItems.length === 0 ? (
                <p className="mt-8 text-sm text-[#4A1B2C]/75">
                  Your bag is empty. Pick a size and tap Sip It to add a Kumo latte.
                </p>
              ) : (
                <ul className="list-none p-0 m-0 mt-5 space-y-4">
                  {cartItems.map((item) => (
                    <li
                      key={item.size}
                      className="flex items-center justify-between pb-4 border-b border-[#4A1B2C]/10"
                    >
                      <div>
                        <p className="m-0 font-bold text-[#4A1B2C]">
                          Matcha Strawberry Latte
                        </p>
                        <p className="m-0 text-sm text-[#4A1B2C]/70 tabular-nums">
                          Size {item.size} · ${item.price.toFixed(2)} each
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateCartItemQty(item.size, -1)}
                          aria-label={`Remove one size ${item.size}`}
                          className="w-7 h-7 rounded-full bg-[#4A1B2C] text-white font-bold text-sm border-none cursor-pointer"
                        >
                          −
                        </button>
                        <span className="w-5 text-center font-bold text-sm tabular-nums text-[#4A1B2C]">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartItemQty(item.size, 1)}
                          aria-label={`Add one size ${item.size}`}
                          className="w-7 h-7 rounded-full bg-[#4A1B2C] text-white font-bold text-sm border-none cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pt-5 border-t border-[#4A1B2C]/15">
              <div className="flex items-center justify-between mb-4">
                <span className="font-bold text-[#4A1B2C]">Subtotal</span>
                <span className="disp text-2xl text-[#4A1B2C] tabular-nums">
                  ${subtotal.toFixed(2)}
                </span>
              </div>
              <button
                type="button"
                disabled={cartItems.length === 0}
                onClick={() => {
                  setCartOpen(false);
                  showToast('Order placed! Your Kumo cloud latte is being whisked.');
                  setCartItems([]);
                  setCartCount(0);
                }}
                className="disp w-full h-12 rounded-full bg-[#4A1B2C] text-white text-lg border-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Checkout
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
