export const LIQUID_MODAL_SPRING = {
  type: 'spring' as const,
  stiffness: 390,
  damping: 28,
  mass: 0.82,
};

export const LIQUID_MODAL_EXIT_TRANSITION = {
  type: 'spring' as const,
  stiffness: 540,
  damping: 38,
  mass: 0.62,
  restDelta: 0.01,
  restSpeed: 0.05,
};

export const LIQUID_BACKDROP_TRANSITION = {
  duration: 0.24,
  ease: [0.16, 1, 0.3, 1] as const,
};

export const LIQUID_BUTTON_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 28,
};

export const LIQUID_BACKDROP_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: LIQUID_BACKDROP_TRANSITION,
  },
  exit: {
    opacity: 0,
    pointerEvents: 'none' as const,
    transition: { duration: 0.18, ease: [0.4, 0, 1, 1] as const },
  },
};

export const LIQUID_MODAL_VARIANTS = {
  hidden: {
    opacity: 0,
    scale: 0.91,
    y: 22,
  },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      ...LIQUID_MODAL_SPRING,
      opacity: { duration: 0.2, ease: [0.16, 1, 0.3, 1] as const },
    },
  },
  exit: {
    opacity: 0,
    scale: 0.94,
    y: 12,
    transition: {
      ...LIQUID_MODAL_EXIT_TRANSITION,
      opacity: { duration: 0.16, ease: [0.4, 0, 1, 1] as const },
    },
  },
};
