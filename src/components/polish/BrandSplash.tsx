import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

export function BrandSplash() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 780);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          key="brand-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          aria-hidden="true"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#F7FAFC]"
        >
          <div className="flex flex-col items-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-[16px] border border-[#E2E8F0] bg-white elev-soft">
              <svg width="30" height="30" viewBox="0 0 32 32" fill="none">
                <motion.path
                  d="M5 23C10 23 11.5 8 16.5 8C20.5 8 22.5 19.5 27 14.5"
                  stroke="#00BFFF"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1] }}
                />
                <motion.path
                  d="M5 26.5H27"
                  stroke="#0F172A"
                  strokeOpacity="0.22"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.4, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
                />
              </svg>
            </div>
            <motion.p
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="font-display text-[17px] font-bold tracking-tight text-[#0F172A]"
            >
              Learning Curve
            </motion.p>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
