import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@main': resolve(__dirname, 'src/main')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          taskbar: resolve(__dirname, 'src/preload/taskbar.ts'),
          island: resolve(__dirname, 'src/preload/island.ts'),
          controls: resolve(__dirname, 'src/preload/controls.ts'),
          settings: resolve(__dirname, 'src/preload/settings.ts'),
          launchpad: resolve(__dirname, 'src/preload/launchpad.ts'),
          focus: resolve(__dirname, 'src/preload/focus.ts'),
          wallpaper: resolve(__dirname, 'src/preload/wallpaper.ts'),
          widgets: resolve(__dirname, 'src/preload/widgets.ts'),
          recorder: resolve(__dirname, 'src/preload/recorder.ts')
        }
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve(__dirname, 'src/renderer'),
        '@shared': resolve(__dirname, 'src/renderer/shared')
      }
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          taskbar: resolve(__dirname, 'src/renderer/taskbar/index.html'),
          island: resolve(__dirname, 'src/renderer/island/index.html'),
          controls: resolve(__dirname, 'src/renderer/controls/index.html'),
          settings: resolve(__dirname, 'src/renderer/settings/index.html'),
          launchpad: resolve(__dirname, 'src/renderer/launchpad/index.html'),
          focus: resolve(__dirname, 'src/renderer/focus/index.html'),
          wallpaper: resolve(__dirname, 'src/renderer/wallpaper/index.html'),
          widgets: resolve(__dirname, 'src/renderer/widgets/index.html'),
          recorder: resolve(__dirname, 'src/renderer/recorder/index.html')
        },
        output: {
          // Keep each window's HTML in its own folder so loadFile() paths match
          assetFileNames: '[name]-[hash][extname]',
          chunkFileNames: '[name]-[hash].js',
          entryFileNames: '[name]-[hash].js'
        }
      }
    }
  }
})
