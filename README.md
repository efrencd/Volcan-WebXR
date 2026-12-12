# Volcan WebXR

Proyecto creado por Efrén C.D. Mas información en [http:www.jameo.net](http://www.jameo.net).

**El proyecto está disponible en [volcan.jameo.net](https://volcan.jameo.net/).**

Volcan WebXR es un proyecto de experimentación con WebXR y Three.js. Explora cómo cambia la percepción de la escala al pasar de una maqueta sobre tu mesa a estar al pie del mismo volcán en un entorno virtual.

**Para disfrutar de la experiencia completa, abre el enlace en el navegador de unas Meta Quest o de otro visor de realidad virtual compatible con WebXR y realidad mixta.** También puedes explorar el modelo en 3D desde el ordenador o el móvil.

## Características principales

- **Realidad mixta.** Coloca el volcán en tu entorno, ajusta su tamaño y ábrelo para seguir el recorrido del magma desde la cámara magmática hasta el cráter.
- **Erupciones variables.** Observa cómo cambia la intensidad de cada erupción y cómo la lava desciende por las laderas.
- **Sonido espacial.** Acércate al cráter para escuchar el burbujeo de la lava.
- **Manos y mandos.** Usa el panel flotante o lanza una onda de choque con la mano derecha para provocar una erupción.
- **Modo Tamaño real.** Teletranspórtate desde la base hasta un punto desde el que puedas ver el volcán completo.

## Controles

- En ordenador, arrastra para girar, usa la rueda para acercarte y mantén Ctrl al arrastrar para desplazar la vista.
- En realidad mixta, apunta al suelo con la derecha para colocar el volcán. El panel de la izquierda permite abrirlo, cambiar la escala y activar la erupción.
- En Tamaño real, apunta al suelo con la derecha y junta el índice y el pulgar o pulsa el gatillo para teletransportarte.

## Desarrollo

Usa Node.js 22.12 o posterior y npm. Ejecuta `npm ci` y después `npm run dev`. Para probar WebXR desde el visor necesitas HTTPS y un navegador compatible.

`npm run build` genera la web estática en `dist/`. Puedes comprobarla con `npm run preview`.

El modelo ya está incluido en `public/media/volcan.glb`. Para regenerarlo instala NumPy, SciPy y Pillow en el entorno de Python accesible con `python` y ejecuta `npm run model`.

Las licencias de los recursos de [manos](public/media/hands/LICENSE.md) y [mandos](public/media/touch-plus/LICENSE.md) acompañan a los modelos.
