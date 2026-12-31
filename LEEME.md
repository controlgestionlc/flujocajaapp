# Control Tesorería

App para PC y celular. Sin configurar nada funciona en modo local (guarda solo en ese equipo).

## Publicarla
Sube la carpeta completa a GitHub Pages o Netlify. Debe abrirse con https para poder instalarse.
Para instalar: en Chrome o Edge, menú > Instalar app. En el celular, menú > Agregar a pantalla de inicio.

## Sincronizar con Firebase
1. Crea un proyecto en console.firebase.google.com, aparte del de tus otras apps.
2. Authentication > Sign-in method > activa Correo/contraseña.
3. Authentication > Users > agrega tu usuario y el de la tesorera. Hazlo antes del paso 5.
4. Firestore Database > Crear base de datos, en modo producción.
5. Firestore > Reglas > pega `firestore.rules` con los correos reales (en minúsculas) y publica.
6. Configuración del proyecto > Tus apps > Web > copia la configuración en `config.js`.
7. Authentication > Settings > Dominios autorizados > agrega el dominio donde publicaste.
8. Sube los archivos de nuevo. Si ya cargaste datos en modo local, descarga antes un respaldo y restáuralo después de entrar.

El `apiKey` de Firebase puede ser público. Lo que protege los datos son las reglas del paso 5.

## Cómo calcula
- Saldo según la app = saldo de partida + pagos, cobros y movimientos registrados.
- Debería haber en el banco = saldo de partida + movimientos marcados como pasados.
- Diferencia = saldo del banco menos lo que debería haber.
- El flujo proyecta cada documento pendiente en su fecha de pago. Lo atrasado se proyecta para hoy.

## Al publicar cambios
Sube el número de versión en la primera línea de `sw.js`.
