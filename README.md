# Flux. v1.0

Aplicación local para Windows que permite descargar, recortar y convertir videos y audios, extraer fotogramas y convertir imágenes. Se abre en el navegador y guarda cada resultado con el diálogo de Windows.

## Instalación

Requisitos probados en Windows con Node.js 24, npm, Python 3.12 con pip, FFmpeg y FFprobe en el PATH. Para video se necesitan los codificadores libx264, libvpx-vp9, AAC y libopus, y para MP3 se necesita libmp3lame.

Desde PowerShell, elegí un nombre de carpeta sin punto final.

```powershell
git clone https://github.com/romanvsc/Flux..git Flux
Set-Location Flux
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Abrí [Flux en el navegador](http://127.0.0.1:48371). En **Ajustes**, pulsá **Actualizar** para instalar o actualizar yt-dlp desde PyPI en la carpeta local `.tools`. También podés usar yt-dlp desde el PATH si no instalaste la copia local. El actualizador comprueba la versión nueva antes de activarla. Los archivos de configuración local y las herramientas descargadas no se versionan.

Para abrir Flux con doble clic, ejecutá `powershell.exe -NoProfile -File scripts/shortcut.ps1` desde la carpeta del proyecto. El acceso directo depende de esa ubicación.

## Uso y preferencias

Pegá el enlace de un video público individual de YouTube, Instagram o TikTok, o arrastrá un archivo de audio, video o imagen. Elegí formato y calidad y confirmá el destino. Si el nombre existe, elegí otro. La cola procesa un trabajo por vez.

En **Ajustes** se elige la carpeta inicial de **Guardar como**. El diálogo sigue apareciendo en cada trabajo. El formato, la resolución máxima de video, el bitrate de MP3 y el tema se guardan en el navegador. Los cambios se aplican al cargar el próximo archivo. Si la fuente es de menor resolución, se conserva la original.

Cerrar la pestaña mantiene la cola en marcha. **Salir de Flux** elimina la actividad y los temporales de la sesión. Si el proceso termina abruptamente pueden quedar carpetas Flux- en el directorio temporal de Windows. Los archivos locales se copian temporalmente al equipo durante el análisis. Reservá espacio para la entrada, la vista previa y la salida. Las selecciones sin enviar caducan tras una hora. Las vistas previas de videos de 15 minutos o 512 MiB en adelante se preparan a pedido.

## Verificación

| Comando | Cobertura |
| --- | --- |
| `npm test` | Reglas, cola, cancelaciones, códecs y conversiones con FFmpeg y Sharp |
| `npm run test:ui` | Chrome instalado, después de compilar. Usa el puerto 48372 |
| `npm run test:large` | Genera un video de 30 minutos, prepara la vista previa, cancela una conversión y exporta un recorte. Reservá 6 GB libres |

## Funcionamiento

React y Tailwind consumen la API local y reciben el estado por eventos del servidor. El dominio valida formatos y calidad. La cola en memoria ejecuta tareas que usan adaptadores de Windows, yt-dlp y FFmpeg. El servicio escucha únicamente en 127.0.0.1 y usa el mismo origen que la interfaz. Para actualizar la app, salí desde Ajustes, compilá y volvé a abrirla.

MP4 y MOV usan H.264 y AAC. WebM usa VP9 y Opus. Se reutilizan pistas compatibles sin recodificar cuando es posible. La resolución seleccionada limita el lado corto y no amplía el original. Los videos sin sonido se conservan sin audio. La salida de audio admite MP3 y WAV PCM de 16 bits. Se usa la primera pista de cada tipo, sin subtítulos.

Usá enlaces de contenido que puedas descargar. La disponibilidad, resolución y miniatura dependen de cada plataforma. Flux no usa cookies de sesión. No procesa listas, carruseles ni transmisiones en curso.

## Editor

En videos y audios locales se prepara una copia para reproducción. En enlaces, **Previsualizar y recortar** descarga una copia temporal de menor calidad cuando está disponible. La línea de tiempo permite arrastrar extremos o introducir segundos. **Probar** reproduce la selección. Al guardar un corte remoto, Flux pide el intervalo a yt-dlp. La cantidad de datos transferida depende del servidor y puede incluir material fuera de la selección.

- **Video** permite recortar, quitar el sonido, cambiar dimensiones y FPS o aumentar la compresión. Esta última opción usa mayor compresión de video y menor bitrate de audio. No garantiza un tamaño final específico.
- **Audio** exporta el intervalo seleccionado a MP3 o WAV.
- **GIF** genera una animación en bucle. Por defecto limita el ancho a 640 px y usa 12 FPS. Para evitar archivos pesados conviene elegir pocos segundos.
- **Fotograma** guarda la posición del reproductor en PNG, JPG, WebP o AVIF. Para convertir imágenes fijas, arrastrá directamente un archivo de esos formatos. JPG aplica fondo blanco a las transparencias.
- Para conservar proporciones, indicá solo ancho o alto. Completar ambos campos fuerza esas dimensiones. Los videos necesitan dimensiones pares. Las opciones de FPS aceptan de 1 a 120.

El fotograma se extrae del original, no de la copia de reproducción. Los tiempos se ajustan a los fotogramas y muestras disponibles.
