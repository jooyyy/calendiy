// 首页：展示各模板预览图；悬停后平铺横排并自动滚动，悬停单张时放大并停住。

import { createBounceCards } from './bounce-cards.js';

const root = document.querySelector('#heroCards');
if (root) {
  createBounceCards(root, {
    cardSize: 380,
    stackSpread: 48,
    rotation: 7.5,
    arc: 14,
    rowScale: 1,
    rowGap: 0.1,
    hoverScale: 1.07,
    scrollSpeed: 82,
    hoverDelay: 0.45,
    autoExpand: () => window.matchMedia('(max-width: 620px)').matches,
    compactWidth: 620,
    compactReferenceWidth: 620,
    bounciness: 0.55,
    animationDelay: 0.2,
    animationStagger: 0.045,
    enableHover: true,
    referenceWidth: 900
  });
}
