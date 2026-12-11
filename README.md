# Brisha Glam

Tienda de maquillaje y boxes. La tienda y el panel funcionan en español y los precios se muestran en soles.

## Ejecutar en tu computadora

Instala Node.js 24 o superior. Desde la carpeta del proyecto, en PowerShell:

```powershell
$env:ADMIN_EMAIL = Read-Host "Ingresa tu correo para acceder como jefe"
$env:ADMIN_PASSWORD = Read-Host "Elige una contraseña de administración de al menos 12 caracteres"
npm start
```

Abre http://localhost:3000 para ver la tienda y http://localhost:3000/admin para administrar productos y pedidos. Ingresa con el correo configurado en `ADMIN_EMAIL` y la contraseña que elegiste. Si no configuras el correo, el acceso usa `jefe`. Desde Personal puedes crear y desactivar cuentas individuales, y restablecer su contraseña con el rol Administrador, Vendedor o Delivery. El administrador gestiona inventario y pedidos, y el vendedor consulta y actualiza pedidos. Delivery puede despachar pedidos listos y marcarlos como entregados. Registra tus productos reales con precio, stock y, si tienes una, una URL HTTPS de la foto.

Los pedidos guardan el nombre y celular de la clienta, el detalle del carrito y el subtotal. El stock se actualiza al registrar el pedido. Coordina el envío y el pago directamente con la clienta.

## Alojamiento

El servidor usa Node.js y SQLite. Configura `ADMIN_EMAIL` y `ADMIN_PASSWORD` como variables privadas, `SECURE_COOKIES=1` detrás de HTTPS y `DATA_DIR` en un disco persistente. Ejecuta `npm start`. El servidor respeta la variable `PORT`. Usa una sola instancia con acceso al disco y respalda periódicamente la base de datos. Por defecto, los datos locales quedan en `data/brisha.sqlite`.

## Recuperación del personal

Para cambiar la contraseña de jefatura, detén el servidor, configura una nueva `ADMIN_PASSWORD` en la terminal y ejecuta `npm start`. Jefatura puede cambiar las contraseñas del resto del personal desde **Personal**. Ambos cambios invalidan las sesiones anteriores de la cuenta.

## Cuentas de clientes

En la tienda, **Mi cuenta** permite registrarse con nombre, correo y celular peruano. El acceso y la recuperación admiten el correo o el celular. Las cuentas anteriores pueden agregar el celular tras iniciar sesión. Al registrarse la clienta recibe un código privado de recuperación que debe guardar. En **Olvidé mi contraseña**, puede usar el correo o celular junto con ese código para elegir una contraseña nueva; el sistema le entrega un código nuevo y cierra las sesiones anteriores.


## Dashboard y reportes

El Dashboard muestra inventario y estados de pedidos. Jefatura tiene un apartado separado de Reportes de ventas con filtros por periodo, líder por importe y registro manual de ventas de TikTok, WhatsApp e Instagram. El canal Web se calcula con los pedidos entregados. Los registros manuales de ventas externas se usan para los reportes y no descuentan inventario.

Jefatura puede consultar las cuentas registradas desde Clientes. Los pedidos realizados con sesión iniciada se vinculan a la cuenta y su estado se consulta en Mi cuenta → Mis pedidos.


## Power BI

En **Dashboard → Power BI** puedes descargar `brisha-ventas.csv`. Incluye fecha, canal e importe en soles y omite los datos personales. Importa el CSV desde **Obtener datos → Texto/CSV** en Power BI Desktop. Usa coma como separador, fecha ISO para Fecha e importe decimal con punto para ImportePEN. Puedes graficar el importe por fecha y canal, y añadir filtros de fecha o canal. Para actualizar un informe basado en este CSV, reemplaza el archivo con una nueva descarga y actualiza el modelo en Power BI.

En Power BI Service, abre el informe publicado en tu área de trabajo y elige **Archivo → Insertar informe → Sitio web o portal**. Copia el enlace seguro de `app.powerbi.com/reportEmbed`. En Brisha Glam, entra como jefatura y abre **Dashboard → Power BI → Configurar informe**. Pega el enlace y pulsa **Guardar informe**. Se guarda en la base de datos de la tienda. En instalaciones administradas también puedes usar la variable opcional `POWER_BI_EMBED_URL` como valor inicial.

El informe se muestra dentro del Dashboard cuando el panel se sirve por HTTPS. En la dirección local HTTP, usa **Abrir Power BI**. Microsoft valida la sesión y los permisos del informe. Usa el enlace privado de inserción.

## Verificación de calidad

Ejecuta `npm test` antes de publicar. Consulta [CALIDAD.md](CALIDAD.md) para el alcance y los criterios de aceptación.


## Pagos coordinados

Configura `YAPE_NUMBER`, `BCP_ACCOUNT` y `BCP_CCI` en el entorno del servidor. Para mostrar el QR original de Yape configura `YAPE_QR_PATH` con la ruta al PNG (hasta 2 MB). Jefatura y administración confirman el pago desde Pedidos. La tienda guarda el método y muestra el estado de confirmación en Mis pedidos. El pago se realiza fuera de la tienda. Sin métodos configurados, el pedido sigue disponible para coordinación manual.

Para Yape y BCP, las clientas inician sesión antes de hacer el pedido. Desde **Mi cuenta → Mis pedidos** pueden subir una captura JPG o PNG de hasta 4 MB. En **Pedidos**, jefatura y administración pueden abrir el comprobante y confirmar el pago después de verificar el abono. Los comprobantes quedan en la base de datos de la tienda.


## Vercel y Neon

Vercel requiere Node.js 24 y `DATABASE_URL` de una base Neon configurada con el esquema en `postgres.sql`. Define también `ADMIN_EMAIL` y tu propia `ADMIN_PASSWORD` en las variables privadas de Vercel. Los accesos existentes siguen gestionados por Brisha Glam. El servidor local sigue usando SQLite cuando no se define `DATABASE_URL`.

La base de Vercel empieza vacía. Copiar los registros existentes requiere el archivo SQLite de la instalación local. Conserva una copia antes de trasladar los datos.

## Inversiones

Jefatura registra y edita inversiones por fecha y categoría. Reportes de ventas compara las ventas con las inversiones del periodo.


## Nueva plataforma de servicios y reservas

La rama de trabajo `feature/brisha-glam-servicios` incorpora la primera versión del sitio de servicios y el módulo de citas. Rutas disponibles en esa rama:

- `/`: página pública Brisha.Glam.
- `/reservar`: inicio de sesión de clienta y solicitud de cita.
- `/empleado`: acceso del equipo y agenda de citas asignadas.
- `/gestion-servicios`: administración de servicios, invitaciones, citas y reportes (requiere sesión de jefatura o administración).
- `/admin`: panel general; contiene el acceso a Servicios y citas.

### Correo SMTP requerido

Para enviar invitaciones, enlaces de recuperación de empleados y avisos de citas, configura estas variables privadas en el entorno de ejecución (no las publiques en GitHub):

- `SITE_URL`: URL pública completa, por ejemplo `https://tu-dominio.vercel.app`.
- `SMTP_HOST`: servidor SMTP de tu proveedor. Para Gmail: `smtp.gmail.com`.
- `SMTP_PORT`: `587` (STARTTLS) o `465` (TLS).
- `SMTP_USER`: correo remitente.
- `SMTP_PASS`: contraseña de aplicación de Gmail, no la contraseña normal.
- `SMTP_FROM`: opcional; nombre y dirección del remitente.

En Gmail, activa la verificación en dos pasos y crea una contraseña de aplicación desde la configuración de seguridad de tu cuenta. Guarda esa contraseña solo como `SMTP_PASS` en las variables de entorno de Vercel.

### Datos de servicios y agenda

El panel permite crear servicios con categoría, precio y duración; invitar a colaboradores por correo; asignar citas; confirmar/rechazar/cancelar y consultar un resumen de reservas e ingresos. El calendario inicial ofrece turnos de lunes a viernes de 09:00 a 19:00 y sábados hasta las 15:00, hora de Lima; domingos no disponibles. Esta disponibilidad inicial está definida en el servidor y todavía no tiene editor de horarios.

La modalidad local o a domicilio se elige al reservar. Los precios se guardan como importes enteros en soles.

### Estado de alcance

La recuperación por enlace de 15 minutos y un solo uso está implementada para colaboradores. El registro actual de clientas conserva el flujo de cuenta que ya existía en la tienda; aún debe migrarse a verificación de correo y recuperación por enlace. La edición y cancelación de citas desde la cuenta de clienta, recordatorios automáticos, editor de horarios, y pruebas integrales del nuevo flujo están pendientes. Configurar SMTP, la base de datos PostgreSQL en Vercel y probar el envío real es obligatorio antes de abrir reservas al público.
