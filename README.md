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
