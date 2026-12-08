"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

/**
 * GSAP + ScrollTrigger Landing Page Choreography Engine:
 * - Scrubbed top reading progress bar
 * - Hero scroll parallax & 3D perspective ScrollTrigger scrub
 * - Batch-staggered card waterfalls (ScrollTrigger.batch)
 * - Masked editorial heading reveals
 * - Scrubbed multi-layer depth parallax & numeric stat counters
 */
export function GsapLandingOrchestrator({ children }: { children: React.ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        // 1. Scrubbed Top Scroll Progress Bar
        if (progressRef.current) {
          gsap.to(progressRef.current, {
            scaleX: 1,
            ease: "none",
            scrollTrigger: {
              trigger: containerRef.current,
              start: "top top",
              end: "bottom bottom",
              scrub: 0.25,
            },
          });
        }

        // 2. Hero Copy Subtle Scroll Drift & Hero Stage 3D Scrub
        const heroSection = containerRef.current?.querySelector<HTMLElement>("[data-gsap-hero-section]");
        const heroCopy = containerRef.current?.querySelector<HTMLElement>("[data-gsap-hero-copy]");
        if (heroSection && heroCopy) {
          gsap.to(heroCopy, {
            y: -36,
            opacity: 0.4,
            ease: "none",
            scrollTrigger: {
              trigger: heroSection,
              start: "top top",
              end: "65% top",
              scrub: 0.6,
            },
          });
        }

        const heroStage = containerRef.current?.querySelector<HTMLElement>("[data-gsap-hero-stage]");
        if (heroStage) {
          gsap.fromTo(
            heroStage,
            {
              rotateX: 8,
              scale: 0.95,
              transformPerspective: 1400,
              transformOrigin: "center top",
            },
            {
              rotateX: 0,
              scale: 1.01,
              ease: "none",
              scrollTrigger: {
                trigger: heroStage,
                start: "top 95%",
                end: "top 22%",
                scrub: 0.75,
              },
            }
          );
        }

        // 3. Smooth Section-Level Reveals (for unbatched blocks)
        const revealSections = gsap.utils.toArray<HTMLElement>("[data-gsap-reveal]");
        revealSections.forEach((section) => {
          gsap.fromTo(
            section,
            { y: 36, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              duration: 0.8,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: {
                trigger: section,
                start: "top 88%",
                toggleActions: "play none none none",
                once: true,
              },
            }
          );
        });

        // 4. Masked Editorial Section Heading Reveals
        const headings = gsap.utils.toArray<HTMLElement>("[data-gsap-heading]");
        headings.forEach((heading) => {
          gsap.fromTo(
            heading,
            {
              y: 28,
              opacity: 0,
              clipPath: "inset(0 0 28% 0)",
            },
            {
              y: 0,
              opacity: 1,
              clipPath: "inset(0 0 0% 0)",
              duration: 0.75,
              ease: "power3.out",
              clearProps: "transform,clipPath,opacity",
              scrollTrigger: {
                trigger: heading,
                start: "top 88%",
                once: true,
              },
            }
          );
        });

        // 5. GSAP Batch-Staggered Card Cascades
        const staggerItems = gsap.utils.toArray<HTMLElement>("[data-gsap-stagger-item]");
        if (staggerItems.length > 0) {
          gsap.set(staggerItems, { y: 34, opacity: 0, scale: 0.97 });
          ScrollTrigger.batch(staggerItems, {
            start: "top 89%",
            once: true,
            batchMax: 4,
            onEnter: (batch) => {
              gsap.to(batch, {
                y: 0,
                opacity: 1,
                scale: 1,
                duration: 0.7,
                stagger: 0.085,
                ease: "power3.out",
                clearProps: "transform,opacity",
              });
            },
          });
        }

        // 6. Floating Scrubbed Depth Parallax Elements
        const parallaxEls = gsap.utils.toArray<HTMLElement>("[data-gsap-parallax]");
        parallaxEls.forEach((el) => {
          const speed = Number(el.dataset.gsapParallax || "35");
          gsap.to(el, {
            y: -speed,
            ease: "none",
            scrollTrigger: {
              trigger: el,
              start: "top bottom",
              end: "bottom top",
              scrub: 0.6,
            },
          });
        });

        // 7. Continuous GPU Drift on Ambient Decorative Orbs
        const floatEls = gsap.utils.toArray<HTMLElement>("[data-gsap-float]");
        floatEls.forEach((el, idx) => {
          gsap.to(el, {
            y: idx % 2 === 0 ? -18 : 18,
            x: idx % 2 === 0 ? 12 : -12,
            duration: 5 + (idx % 3),
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
          });
        });

        // 8. Animated Metric Counters on Scroll
        const counterEls = gsap.utils.toArray<HTMLElement>("[data-gsap-counter]");
        counterEls.forEach((el) => {
          const targetVal = Number(el.dataset.gsapCounter || "0");
          const suffix = el.dataset.gsapSuffix || "";
          const decimals = Number(el.dataset.gsapDecimals || "0");
          const obj = { value: 0 };

          gsap.to(obj, {
            value: targetVal,
            duration: 1.5,
            ease: "power2.out",
            scrollTrigger: {
              trigger: el,
              start: "top 92%",
              once: true,
            },
            onUpdate: () => {
              if (decimals > 0) {
                el.textContent = `${obj.value.toFixed(decimals)}${suffix}`;
              } else {
                el.textContent = `${Math.round(obj.value).toLocaleString("en-IN")}${suffix}`;
              }
            },
          });
        });
      }, containerRef);

      const refreshTimer = window.setTimeout(() => {
        ScrollTrigger.refresh();
      }, 350);

      if (typeof document !== "undefined" && document.fonts?.ready) {
        document.fonts.ready.then(() => ScrollTrigger.refresh()).catch(() => {});
      }

      return () => {
        window.clearTimeout(refreshTimer);
        ctx.revert();
      };
    });

    return () => {
      mm.revert();
    };
  }, []);

  return (
    <div ref={containerRef} className="relative flex flex-1 flex-col">
      {/* GSAP Scrubbed Scroll Progress Bar */}
      <div
        ref={progressRef}
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 z-[60] h-[3px] origin-left scale-x-0 bg-gradient-to-r from-[#006D77] via-[#83C5BE] to-emerald-400 pointer-events-none shadow-[0_0_10px_rgba(131,197,190,0.6)]"
      />
      {children}
    </div>
  );
}
