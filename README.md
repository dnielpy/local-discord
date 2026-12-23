# Local Discord

Chat para la red local: cuentas, usuarios en línea, canales de texto y de voz, grupos, mensajes directos, fotos, llamadas y videollamadas (WebRTC con respaldo por el servidor) y panel de administración.

## Estructura

Monorepo de [Turborepo](https://turbo.build) con cuatro apps:

- `apps/api`: backend en FastAPI con PostgreSQL (SQLAlchemy async + Alembic). Capas: `api` (rutas y dependencias), `services` (casos de uso), `repositories` (acceso a datos), `models`, `schemas` y `realtime` (WebSocket, salas de voz y relay de audio y vídeo).
- `apps/web`: frontend en React + TypeScript con Vite y Zustand. Organizado por funcionalidades en `src/features`, con la lógica en `src/controllers` y los servicios del navegador (WebSocket, motor de voz) en `src/services`.
- `apps/mobile`: app para Android e iOS en Flutter (Dart). Usa la misma API y el mismo WebSocket que la web.
- `apps/ios`: app para iPhone con Capacitor. Abre la web del servidor dentro de una app nativa, con llamadas y videollamadas.

## Desarrollo

Requisitos: Node 22+, [uv](https://docs.astral.sh/uv/) y un PostgreSQL.

```bash
npm install
cd apps/api && uv sync && uv run alembic upgrade head && cd ../..
npm run dev
```

La API escucha en `http://127.0.0.1:8001` (cambia `DATABASE_URL` si tu Postgres no está en `localhost:5432`) y la web en `http://localhost:5173`, que reenvía `/api`, `/uploads` y `/ws` a la API.

Otros comandos: `npm run build`, `npm run lint`, `npm run typecheck` y `npm run test` (los tests de la API usan `TEST_DATABASE_URL`).

### Entorno virtual de Python (venv)

El backend vive en su propio entorno virtual, `apps/api/.venv`, para que sus dependencias no se mezclen con las del sistema. Lo crea y lo mantiene [uv](https://docs.astral.sh/uv/) a partir de `pyproject.toml` y `uv.lock`, con la versión de Python fijada en `.python-version` (3.12; uv la descarga si no la tienes). La carpeta `.venv` está en `.gitignore`: nunca se sube al repo.

```powershell
cd apps/api
uv sync                       # crea .venv e instala las dependencias (repítelo tras cada git pull)
uv run pytest                 # cualquier comando con "uv run" usa el venv sin activarlo
.venv\Scripts\Activate.ps1    # opcional: activarlo en PowerShell (en Linux/macOS: source .venv/bin/activate)
```

Para añadir una dependencia usa `uv add <paquete>` (o `uv add --dev <paquete>` si solo es para desarrollo), no `pip install`: así se actualizan `pyproject.toml` y `uv.lock` y el resto del equipo obtiene lo mismo con `uv sync`. En VS Code, elige `apps/api/.venv` como intérprete de Python (*Python: Select Interpreter*).

### App móvil (Flutter)

Requisitos: [Flutter](https://docs.flutter.dev/get-started/install) y el SDK de Android (Android Studio).

```bash
cd apps/mobile
flutter pub get
flutter run                     # en un móvil conectado por USB o un emulador
flutter build apk --release     # APK universal (todos los móviles) en build/app/outputs/flutter-apk/app-release.apk
```

Publica siempre el APK **universal**: el de `--split-per-abi` para `arm64` no instala en móviles con Android de 32 bits (p. ej. Redmi 9A).

Al abrir la app se indica la dirección del servidor (por defecto `https://10.40.43.100:8000`). La app acepta el certificado autofirmado solo para el servidor indicado. Incluye inicio de sesión y registro, canales de texto y de voz, grupos, mensajes directos en tiempo real, envío de fotos y llamadas de voz y vídeo (conexión directa en la red local; el respaldo de audio por el servidor de la web aún no está en la app).

#### Firma y actualizaciones

Android solo instala una actualización si está firmada con **la misma clave** que la versión instalada. La clave de release (`charla-release.jks`) y sus contraseñas **no están en el repo**: quien publique necesita una copia y el archivo `apps/mobile/android/key.properties`:

```properties
storeFile=C:/Users/<tú>/keys/charla-release.jks
storePassword=...
keyPassword=...
keyAlias=charla
```

Sin ese archivo la app se firma con la clave de depuración de tu equipo: vale para probar, pero ese APK no actualiza la app publicada. Si la clave se pierde, todos tendrán que desinstalar la app para instalar una firmada con una clave nueva: guarda una copia de seguridad.

La app busca actualizaciones en el canal de publicación (`#/c/5`, `releaseChannel` en `lib/updates/update_service.dart`): al conectar y cada vez que llega un mensaje con un APK llamado `charla-<versión>+<build>.apk` con un build mayor que el instalado, muestra **Actualizar**, lo descarga y abre el instalador de Android (la primera vez pide permitir instalar apps desconocidas para Charla). Para publicar, desde la raíz del repo:

```powershell
$env:CHARLA_USER = "usuario"; $env:CHARLA_PASSWORD = "contraseña"
uv run --project apps/api python apps/mobile/tool/publish_release.py "Novedades de esta versión"
```

El script sube el número de build en `pubspec.yaml`, compila el APK universal firmado, lo sube y lo publica en el canal. Después haz commit del cambio de versión.

Para publicar solo cada vez que alguien suba cambios de la app, deja abierto el vigilante en la máquina que tiene la clave:

```powershell
$env:CHARLA_USER = "usuario"; $env:CHARLA_PASSWORD = "contraseña"
uv run --project apps/api python apps/mobile/tool/watch_releases.py          # --now publica ya, --interval 120 cambia la frecuencia
```

Cada minuto mira `origin/main`. Si hay commits nuevos los baja y, si tocan `apps/mobile`, pasa los tests, compila, publica en el canal y sube el commit del cambio de versión. Necesita el repo en `main` sin cambios sin commitear; si los hay, espera. Ctrl+C lo detiene.

### App para iPhone (Capacitor)

Requisitos: un Mac con Xcode y un Apple ID añadido en *Xcode > Settings > Accounts* (sirve la cuenta gratuita). No hace falta el simulador de iOS.

```bash
npm install
cd apps/ios
npm run device    # compila, firma e instala en el iPhone conectado
npm run compile   # solo comprueba que compila, sin firmar
```

La primera vez, en el iPhone: activa *Ajustes > Privacidad y seguridad > Modo de desarrollador* y confía en tu cuenta en *Ajustes > General > VPN y gestión de dispositivos*. Con una cuenta gratuita la app caduca a los 7 días: conecta el iPhone y repite `npm run device`.

La app carga la web del servidor, así que los cambios de `apps/web` aparecen sin reinstalarla. La dirección está en `apps/ios/capacitor.config.json` y en `apps/ios/www/index.html`. Solo acepta el certificado cuya huella SHA-256 figura en `certificateSha256`; si el servidor genera otro, actualiza ese valor:

```bash
echo | openssl s_client -connect 192.168.20.188:8000 2>/dev/null | openssl x509 -outform der | shasum -a 256
```

## Producción

```bash
cp .env.example .env
docker compose up -d --build
```

Levanta Postgres, la API y un nginx que sirve la web con HTTPS (certificado autofirmado, necesario para el micrófono) en el puerto 8000. Los datos quedan en `DATA_PATH`: `postgres/`, `uploads/` y `tls/`.

### Migrar desde la versión anterior (SQLite)

Con la base antigua en `DATA_PATH/charla.db`:

```bash
docker compose up -d db api
docker compose exec api python -m scripts.import_sqlite /data/charla.db
```

Copia usuarios (con sus contraseñas), sesiones, canales, grupos, mensajes, reacciones y bloqueos. Las fotos siguen en `uploads/`.

### Desplegar desde el panel de admin

Una sola vez, en el servidor:

```bash
sudo bash deploy/install.sh
```

Instala una unidad de systemd que vigila `DATA_PATH/deploy/request`. El botón «Desplegar» del panel de administración crea ese archivo; el servidor entonces hace `git pull`, construye las imágenes y reinicia los contenedores. Si la construcción falla, sigue funcionando la versión anterior. Cuando la imagen está lista, todos los usuarios ven un aviso de que la app se actualizará en 10 segundos antes del corte. Para desplegar a mano con el mismo aviso: `DEPLOY_DIR=$DATA_PATH/deploy bash deploy/deploy.sh`. El registro queda en `DATA_PATH/deploy/deploy.log`.
