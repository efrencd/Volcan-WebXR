# Volcan WebXR

Proyecto creado por Efrén C.D. Mas información en [http:www.jameo.net](http://www.jameo.net).

[Explorar el volcán](https://volcan-xr.pages.dev/)

Explora el exterior del volcán, abre un corte para ver la cámara magmática y activa una erupción. La experiencia usa Three.js y WebXR.

## Controles

- En ordenador, arrastra para girar, usa la rueda para acercarte y mantén Ctrl al arrastrar para desplazar la vista.
- En realidad mixta, apunta al suelo con la derecha para colocar el volcán. El panel de la izquierda permite abrirlo, cambiar la escala y activar la erupción.
- En Tamaño real, apunta al suelo con la derecha y junta el índice y el pulgar o pulsa el gatillo para teletransportarte.

## Desarrollo

Usa Node.js 22.12 o posterior y npm. Ejecuta `npm ci` y después `npm run dev`. Para probar WebXR desde el visor necesitas HTTPS y un navegador compatible.

`npm run build` genera la web estática en `dist/`. Puedes comprobarla con `npm run preview`.

El modelo ya está incluido en `public/media/volcan.glb`. Para regenerarlo instala NumPy, SciPy y Pillow en el entorno de Python accesible con `python` y ejecuta `npm run model`.

Las licencias de los recursos de [manos](public/media/hands/LICENSE.md) y [mandos](public/media/touch-plus/LICENSE.md) acompañan a los modelos.
