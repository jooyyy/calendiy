// 模板与派生样式元数据。模板按月份独立选择，可一键应用到全部月份。

export const TEMPLATE_KEYS = ['illustration', 'memo', 'tracker', 'yearly'];

export const TEMPLATES = {
  illustration: {
    id: 'illustration',
    supportsPhoto: true,
    defaultVariant: 'standard',
    variants: ['standard', 'half', 'frame', 'split']
  },
  memo: {
    id: 'memo',
    supportsPhoto: true,
    defaultVariant: 'journal',
    variants: ['journal', 'monthly']
  },
  tracker: {
    id: 'tracker',
    supportsPhoto: true,
    defaultVariant: 'matrix',
    variants: ['matrix', 'grid']
  },
  yearly: {
    id: 'yearly',
    supportsPhoto: true,
    defaultVariant: 'poster',
    variants: ['poster', 'sidebar']
  }
};

export function normalizeTemplate(value) {
  return TEMPLATE_KEYS.includes(value) ? value : 'illustration';
}

export function normalizeVariant(template, value) {
  const tpl = TEMPLATES[normalizeTemplate(template)];
  return tpl.variants.includes(value) ? value : tpl.defaultVariant;
}

export function templateVariants(template) {
  return TEMPLATES[normalizeTemplate(template)].variants;
}
