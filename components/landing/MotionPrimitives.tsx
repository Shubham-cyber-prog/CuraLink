"use client";

import React from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  type HTMLMotionProps,
} from "framer-motion";

export const CLINICAL_EASE = [0.22, 1, 0.36, 1] as const;

export const CLINICAL_SPRING = {
  type: "spring",
  stiffness: 360,
  damping: 30,
  mass: 0.8,
} as const;

interface MotionSpotlightCardProps extends HTMLMotionProps<"div"> {
  children: React.ReactNode;
  index?: number;
  hoverLift?: number;
  spotlightColor?: string;
  skipEntrance?: boolean;
}

/**
 * Market-grade glass/hairline card with zero-rerender Framer Motion pointer spotlight
 * and staggered viewport entrance (or GSAP-managed batch entrance when skipEntrance=true).
 */
export function MotionSpotlightCard({
  children,
  index = 0,
  hoverLift = -6,
  spotlightColor = "rgba(0, 109, 119, 0.14)",
  skipEntrance = false,
  className = "",
  onMouseMove,
  ...rest
}: MotionSpotlightCardProps) {
  const mouseX = useMotionValue(-300);
  const mouseY = useMotionValue(-300);

  const spotlightBg = useMotionTemplate`radial-gradient(360px circle at ${mouseX}px ${mouseY}px, ${spotlightColor}, transparent 75%)`;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
    onMouseMove?.(e);
  };

  return (
    <motion.div
      initial={skipEntrance ? false : { opacity: 0, y: 20 }}
      whileInView={skipEntrance ? undefined : { opacity: 1, y: 0 }}
      whileHover={{ y: hoverLift }}
      viewport={skipEntrance ? undefined : { once: true, margin: "-40px" }}
      transition={{
        delay: skipEntrance ? 0 : Math.min(index * 0.06, 0.32),
        duration: 0.45,
        ease: CLINICAL_EASE,
      }}
      onMouseMove={handleMouseMove}
      className={`group relative overflow-hidden ${className}`}
      {...rest}
    >
      {/* Pointer-tracking radial illumination */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        style={{ background: spotlightBg }}
      />
      {/* Top hairline specular reflection */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#83C5BE]/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"
      />
      {children}
    </motion.div>
  );
}
