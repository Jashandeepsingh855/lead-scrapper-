"use client";

import { useEffect, type ReactNode } from "react";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

export function SmoothScrollProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);

    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: "vertical",
      gestureOrientation: "vertical",
      smoothWheel: true,
      touchMultiplier: 1.8,
      prevent: (node) =>
        node.hasAttribute?.("data-lenis-prevent") ||
        Boolean(node.closest?.("[data-lenis-prevent]")) ||
        Boolean(node.closest?.("textarea, select")),
    });

    lenis.on("scroll", ScrollTrigger.update);

    const tickerCallback = (time: number) => {
      lenis.raf(time * 1000);
    };

    gsap.ticker.add(tickerCallback);
    gsap.ticker.lagSmoothing(0);

    // Guard iOS Safari BFCache & Home Screen PWA wakeups from freezing or showing a blank screen
    let hiddenAt = 0;
    const isStandalone =
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone) ||
      window.matchMedia?.("(display-mode: standalone)")?.matches;

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        window.location.reload();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (document.visibilityState === "visible") {
        const hasBlankBody = !document.body || document.body.innerText.trim().length === 0;
        const backgroundMs = hiddenAt > 0 ? Date.now() - hiddenAt : 0;
        if (hasBlankBody || (isStandalone && backgroundMs > 90_000)) {
          window.location.reload();
          return;
        }
        lenis.resize();
        ScrollTrigger.refresh();
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      gsap.ticker.remove(tickerCallback);
      lenis.destroy();
    };
  }, []);

  return <>{children}</>;
}
