import { defineConfig, minimal2023Preset as preset } from '@vite-pwa/assets-generator/config'

export default defineConfig({
  preset: {
    ...preset,
    maskable: {
      ...preset.maskable,
      padding: 0.3,
      resizeOptions: { ...preset.maskable.resizeOptions, background: '#111111' },
    },
  },
  images: ['public/favicon.svg'],
})
