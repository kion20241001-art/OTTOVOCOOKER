const catalog = require('../config/catalog');
function own(object, key) {
  return object && Object.prototype.hasOwnProperty.call(object, key)
    ? object[key]
    : undefined;
}
function limited(value, max) {
  return typeof value === 'string' && value.length <= max ? value : '';
}
function parseLaunch(options) {
  options = options && typeof options === 'object' ? options : {};
  const id = limited(own(options, 'sku'), 64);
  const product =
    catalog.products.find((p) => p.id === id) || catalog.products[0];
  const colorId = limited(own(options, 'color'), 16);
  const color =
    product.colors.find((c) => c.id === colorId) || product.colors[0];
  return { product, color };
}
function query(product, color) {
  const safe = parseLaunch({
    sku: product && product.id,
    color: color && color.id
  });
  return `sku=${encodeURIComponent(safe.product.id)}&color=${encodeURIComponent(safe.color.id)}`;
}
module.exports = { parseLaunch, query };
