"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";

/**
 * Lightweight, non-blocking intro transition limited strictly to first landing visit per session.
 * Never delays /login, /register, /dashboard, or repeat page loads.
 */
export function InitialSiteLoader() {
  const pathname = usePathname();
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (pathname !== "/") return;
    try {
      if (sessionStorage.getItem("curalink_seen_intro")) return;
      sessionStorage.setItem("curalink_seen_intro", "1");
    } catch {
      return;
    }

    setIsVisible(true);
    const timer = setTimeout(() => {
      setIsVisible(false);
    }, 240);

    return () => clearTimeout(timer);
  }, [pathname]);

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="initial-site-loader"
          initial={{ opacity: 1 }}
          exit={{
            opacity: 0,
            transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
          }}
          className="fixed inset-0 z-[99999] flex flex-col items-center justify-center bg-background select-none pointer-events-none"
          aria-hidden="true"
        >
          <div className="relative flex flex-col items-center">
            <div className="relative w-16 h-16 flex items-center justify-center mb-3">
              <Image
                src="/logo.png"
                alt="CuraLink"
                width={64}
                height={64}
                className="w-full h-full object-contain drop-shadow-sm"
                priority
              />
            </div>
            <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Cura<span className="text-teal-600 dark:text-teal-400">Link</span>
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
