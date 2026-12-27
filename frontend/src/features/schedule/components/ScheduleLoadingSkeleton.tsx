import { motion, useReducedMotion } from "framer-motion";

export function ScheduleLoadingSkeleton() {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      key="loading"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={reduceMotion ? { duration: 0 } : undefined}
      className="space-y-4"
    >
      <div className="h-20 rounded-2xl bg-sunken motion-safe:animate-pulse" />
      <div className="flex gap-4">
        <div
          className="w-24 rounded-2xl bg-sunken motion-safe:animate-pulse"
          style={{ height: 500 }}
        />
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="flex-1 rounded-2xl bg-sunken/60 motion-safe:animate-pulse"
            style={{ height: 500 }}
          />
        ))}
      </div>
    </motion.div>
  );
}
