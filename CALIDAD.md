# Evaluación de calidad de Brisha Glam

Esta revisión aplica prácticas de planificación y evaluación del software al repositorio. Su alcance es la aplicación Node.js, SQLite y las rutas web verificadas mediante HTTP local.

| Referencia | Aplicación en el proyecto | Evidencia o pendiente |
|---|---|---|
| [ISO/IEC 25001:2014](https://www.iso.org/standard/64787.html) | Definir criterios de aceptación, ejecutar evaluaciones y registrar resultados | Matriz y comando de verificación de este documento |
| [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html) | Orientar la evaluación de la calidad del producto | Adecuación funcional, protección de datos y consistencia del stock se evalúan en los escenarios automatizados |
| [ISO 9001:2026](https://www.iso.org/news/2026/09/ISO9001-2026) | Registrar cambios, resultados e incidencias como evidencia del proceso de trabajo | Git y pruebas aportan evidencia técnica. La conformidad del sistema de gestión de la organización requiere una evaluación adicional |

## Verificación antes de cada publicación

Con Node.js 24, ejecuta `npm test` desde la raíz. La suite arranca la aplicación con una base SQLite temporal y la elimina al terminar. El criterio de aceptación es cero pruebas fallidas.

| Caso | Resultado esperado |
|---|---|
| Acceso y validación | Las páginas responden, las solicitudes inválidas reciben 400 y los datos privados requieren sesión |
| Permisos e inventario | El personal puede entrar con su correo. Los vendedores no pueden gestionar el inventario ni consultar reportes de jefatura. Los artículos ocultos desaparecen del catálogo |
| Pedidos y privacidad | Dos compras simultáneas de la última unidad producen un solo pedido y stock cero. Otra clienta no puede ver el pedido |

Para cada versión registra el commit, la fecha y el resultado. Si una prueba falla, registra cómo reproducirla, corrige la causa y vuelve a ejecutar la suite antes de publicar.

## Verificaciones pendientes en el entorno real

- Recorrer en navegador móvil y escritorio el catálogo, los formularios, el bot y las vistas de cada rol.
- Probar la restauración de un respaldo SQLite en un entorno separado y verificar los registros recuperados.
- Validar el informe privado de Power BI con el enlace real, permisos de Microsoft y el dominio HTTPS.
- Medir el rendimiento con el volumen de datos y concurrencia esperados.
