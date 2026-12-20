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

export const LIQUID_CARD_ELEVATION_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 24,
  mass: 0.82,
};

export const LIQUID_CARD_HOVER_ELEVATION = {
  y: -6,
  scale: 1.014,
  boxShadow:
    '0 24px 48px -14px rgba(15, 23, 42, 0.18), 0 10px 24px -8px rgba(2, 132, 199, 0.15)',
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

export const LIQUID_PANEL_VARIANTS = LIQUID_MODAL_VARIANTS;

export const LIQUID_DRAWER_VARIANTS = {
  hidden: {
    opacity: 0.4,
    x: '100%',
  },
  visible: {
    opacity: 1,
    x: 0,
    transition: {
      ...LIQUID_MODAL_SPRING,
      opacity: { duration: 0.2, ease: [0.16, 1, 0.3, 1] as const },
    },
  },
  exit: {
    opacity: 0.2,
    x: '100%',
    transition: {
      ...LIQUID_MODAL_EXIT_TRANSITION,
      opacity: { duration: 0.16, ease: [0.4, 0, 1, 1] as const },
    },
  },
};

export const LIQUID_DROPDOWN_VARIANTS = {
  hidden: {
    opacity: 0,
    scale: 0.95,
    y: -8,
  },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      ...LIQUID_MODAL_SPRING,
      opacity: { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const },
    },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: -6,
    transition: {
      ...LIQUID_MODAL_EXIT_TRANSITION,
      opacity: { duration: 0.14, ease: [0.4, 0, 1, 1] as const },
    },
  },
};

export const LIQUID_CARD_ENTRANCE_VARIANTS = {
  hidden: {
    opacity: 0,
    y: 10,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      ...LIQUID_CARD_ELEVATION_SPRING,
      opacity: { duration: 0.2, ease: [0.16, 1, 0.3, 1] as const },
    },
  },
};

