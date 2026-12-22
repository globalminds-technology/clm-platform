/**
 * CertFlow brand colours, shared by every portal's tailwind.config.js.
 *
 * The brand is a dark navy-to-indigo gradient (#0F172A -> #1E1B4B). To change the look
 * everywhere, edit this one file.
 *
 * `blue` and `indigo` are remapped onto the brand scale on purpose: the portals were written with
 * Tailwind's light blue (bg-blue-600, text-blue-600, ...) for buttons, links and active
 * states, and this switches all of them at once. New code should use `brand-*` or
 * `bg-brand-gradient`. Status colours (emerald, amber, rose) are not touched.
 */
const brand = {
  50: '#EEF2FF',
  100: '#E0E7FF',
  200: '#C7D2FE',
  300: '#A5B4FC',
  400: '#6366F1',
  500: '#4338CA', // focus rings, small accents
  600: '#312E81', // buttons, links, active text
  700: '#1E1B4B', // hover
  800: '#172033',
  900: '#0F172A', // gradient start (navy)
  950: '#0B1020',
};

module.exports = {
  colors: {
    brand,
    blue: brand,
    indigo: brand,
  },
  backgroundImage: {
    // The signature gradient: wizard panel, primary buttons, active sidebar item, logo tile.
    'brand-gradient': 'linear-gradient(135deg, #0F172A 0%, #1E1B4B 100%)',
  },
  boxShadow: {
    brand: '0 6px 18px rgba(30, 27, 75, 0.28)',
    'brand-lg': '0 8px 24px rgba(30, 27, 75, 0.38)',
  },
};
