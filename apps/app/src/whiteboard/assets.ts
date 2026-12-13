// Excalidraw's fonts come from the app, not a CDN (its default is esm.sh): public/excalidraw-assets/fonts, copied from
// the package's dist/prod/fonts. Imported before Excalidraw is.
;(window as any).EXCALIDRAW_ASSET_PATH = `${import.meta.env.BASE_URL}excalidraw-assets/`
export {}
