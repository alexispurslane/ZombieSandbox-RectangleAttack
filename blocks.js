const blocks = {
  bedrock: '#010101',
  fire: 'rgba(255, 0, 0, 0.7)',
  stone: '#807E79',
  iron: '#61666A',
  power_iron: 'rgba(255, 0, 0, 0.7)',
  wood: '#9F763B',
  dirt: '#AE9A73',
  water: 'rgba(0,72,151,0.5)',
  cloud: 'rgba(255,255,255,0.7)',
  leaves: 'rgba(100, 200, 50, 0.8)',
};

let BLOCK_INTS = {};
let BLOCK_COLORS = [];
let BLOCK_RGBA = [];
Object.keys(blocks).forEach((block, i) => {
  BLOCK_INTS[block] = i;
  BLOCK_COLORS[i] = blocks[block];
  BLOCK_RGBA[i] = parseColor(blocks[block]);
});

// Fire flicker colors (pre-parsed RGBA)
const FIRE_COLORS = [
  '#E25822', '#E27822', '#E29822', '#E2B822',
  '#E23822', '#E2222C', '#E2224C',
];
export const FIRE_RGBA = FIRE_COLORS.map(parseColor);

/**
 * Parse a CSS color string into an [r, g, b, a] float array (0–1 range).
 * Supports #RRGGBB hex, rgba(), and rgb() formats.
 * Returns magenta [1, 0, 1, 1] for unrecognized formats (visible error indicator).
 *
 * @param {string} str - A CSS color string like '#807E79' or 'rgba(0,72,151,0.5)'
 * @returns {number[]} - [r, g, b, a] with each component in 0–1 range
 */
function parseColor(str) {
  if (str.startsWith('#')) {
    var hex = str.slice(1);
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
        1.0,
      ];
    }
  }
  if (str.startsWith('rgba(')) {
    var parts = str.slice(5, -1).split(',');
    return [
      parseInt(parts[0].trim()) / 255,
      parseInt(parts[1].trim()) / 255,
      parseInt(parts[2].trim()) / 255,
      parseFloat(parts[3].trim()),
    ];
  }
  if (str.startsWith('rgb(')) {
    var parts = str.slice(4, -1).split(',');
    return [
      parseInt(parts[0].trim()) / 255,
      parseInt(parts[1].trim()) / 255,
      parseInt(parts[2].trim()) / 255,
      1.0,
    ];
  }
  return [1, 0, 1, 1]; // magenta = error
}

export { BLOCK_INTS, BLOCK_COLORS, BLOCK_RGBA };

export function isShadowProductingBlock(obj) {
  return (
    obj !== BLOCK_INTS.bedrock &&
    obj !== BLOCK_INTS.cloud &&
    obj !== false &&
    obj !== BLOCK_INTS.fire
  );
}
