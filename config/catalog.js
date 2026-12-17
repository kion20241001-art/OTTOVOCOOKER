const item = Object.freeze({
  id: 'ottovo-soup-28',
  name: 'OTTOVO 双耳汤锅',
  subtitle: '把日常煮得更好',
  diameter: 0.28,
  baseDiameter: 0.26,
  height: 0.15,
  modelKind: 'procedural-soup',
  modelNotice: '内置为示意模型，实际外观以实物为准',
  colors: Object.freeze([
    Object.freeze({
      id: 'pink',
      name: '脏脏粉',
      hex: '#c69f97',
      value: 0xc69f97,
    }),
    Object.freeze({
      id: 'cream',
      name: '奶油白',
      hex: '#eee7d8',
      value: 0xeee7d8,
    }),
  ]),
});
module.exports = Object.freeze({
  defaultSku: item.id,
  products: Object.freeze([item]),
});
