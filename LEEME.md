# Control Tesorería

App para PC y celular. Sin configurar nada funciona en modo local (guarda solo en ese equipo).

## Qué va en cada parte
- `docs`: la app. La publica GitHub Pages.
- `functions`: la conexión con Laudus. Corre en Firebase y es la única que conoce las claves.
- `firestore.rules`: bloque para agregar a las reglas del proyecto.

`functions/.env` lleva correos y no se sube a GitHub (está en `.gitignore`). Créalo copiando `functions/.env.example`.

## 1. Firebase
Proyecto: `tesoreriaapp-e8bac`. Tiene datos de otra app (`memberships`, `userDirectory`, `users`). Esta guarda todo bajo `tesoreria/app`, sin tocar lo anterior.
1. Authentication > Users: crea el usuario de la tesorera.
2. Firestore > Reglas: agrega el bloque de `firestore.rules` dentro de las reglas actuales, con los UID reales. No las reemplaces.
3. Para la conexión con Laudus: cambia al plan Blaze y crea una alerta de presupuesto. Pon los correos en `functions/.env`.

## 2. App en GitHub Pages
1. Crea un repositorio y sube esta carpeta con GitHub Desktop, que respeta `.gitignore`.
2. Settings > Pages > Deploy from a branch > `main` y carpeta `/docs`. Con cuenta gratuita el repositorio debe ser público.
3. En Firebase: Authentication > Settings > Dominios autorizados > agrega `tu-usuario.github.io`.

Para instalar: en Chrome o Edge, menú > Instalar app. En el celular, menú > Agregar a pantalla de inicio.

## 3. Conexión con Laudus
En Laudus, por cada empresa: habilita la API en Herramientas > Opciones, y crea un usuario solo para la API, con permiso solo de lectura.

En tu PC, con Node.js instalado, abre PowerShell en esta carpeta:

    npm.cmd install -g firebase-tools
    firebase.cmd login
    npm.cmd install --prefix functions
    firebase.cmd functions:secrets:set LAUDUS_EMPRESAS
    firebase.cmd deploy --only functions

Cuando pida el valor del secreto, pega esto en una sola línea, con tus datos:

    {"76111111-6":{"usuario":"...","clave":"..."},"76222222-7":{"usuario":"...","clave":"..."}}

Queda cifrado en Google. No lo guardes en ningún archivo de esta carpeta.
Después, en la app: Ajustes > Editar empresa > RUT, y luego "Probar Laudus".

Si cambias una clave, repite los dos últimos comandos. Si cambias correos, solo el último.

### Cómo evita duplicados
- Reconoce cada documento por su id de Laudus. Si vino antes por Excel, lo cruza por empresa, folio y RUT.
- Actualiza total, fecha y vencimiento. No toca pagos, conciliación, notas ni fechas de pago editadas a mano.
- Si Laudus anula un documento sin pagos, lo cierra. Si ya tiene pagos, avisa y no lo toca.
- Si un documento desaparece de Laudus, avisa y no lo elimina.
- Por mes, las compras se traen por período del libro: el total debe calzar con el libro de Laudus. Por rango, según fecha de emisión. Las ventas siempre van por fecha de emisión.
- Si en Laudus el vencimiento es igual a la emisión, se usa el plazo del proveedor.
- Honorarios: el monto a pagar es el líquido. La retención se paga aparte al SII: agrégala con "Agregar otro pago".

## Cómo calcula
- Saldo según la app = saldo de partida + pagos, cobros y movimientos registrados.
- Debería haber en el banco = saldo de partida + movimientos marcados como pasados.
- Diferencia = saldo del banco menos lo que debería haber.
- El flujo proyecta cada documento pendiente en su fecha de pago. Lo atrasado se proyecta para hoy.

## Al publicar cambios
Sube el número de versión en la primera línea de `docs/sw.js`.
