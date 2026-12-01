# IAMMETER

Lea sus medidores de energía Wi-Fi [IAMMETER](https://www.iammeter.com) en
Gladys, en la red local: el monofásico **WEM3080** (y el antiguo
**WEM3162**) y los trifásicos **WEM3080T**, **WEM3046T** y **WEM3050T**.
Potencia, índices de importación y exportación, tensión y corriente (por fase
en los trifásicos), listos para la pestaña de energía de Gladys, con un widget
de panel, cuatro disparadores de escena y una acción de escena. Sin cuenta ni
nube: Gladys lee cada medidor directamente, por su API local.

> **Desarrollada sin el hardware: sus comentarios son bienvenidos.** Esta
> integración se ha construido y probado con el simulador oficial de
> IAMMETER, las respuestas documentadas de los medidores y un medidor
> simulado, no con un medidor real. Si algo no funciona como se describe,
> dígalo en el [foro de Gladys](https://community.gladysassistant.com) o en
> las [issues](https://github.com/guim31/gladys-iammeter/issues).

## Lo que necesita

- Gladys Assistant 5.1.0 o posterior.
- Un medidor IAMMETER conectado a su Wi-Fi, en la misma red que Gladys, con
  una dirección IP fija (reserva DHCP en su router).
- El usuario y la contraseña de la página web del medidor: `admin` / `admin`
  de fábrica.

## Instalación

1. En Gladys, abra **Integraciones**, luego **Instalar desde GitHub**, e
   introduzca `https://github.com/guim31/gladys-iammeter`.
2. En la pestaña **Configuración**:
   - **Direcciones IP de los medidores**: una o varias direcciones, separadas
     por comas (`192.168.1.50, 192.168.1.51`). Añada `:puerto` si su medidor
     no responde en el puerto 80.
   - **Usuario** y **Contraseña**: los de la página web del medidor. Deje la
     contraseña vacía si nunca la ha cambiado (`admin`).
   - **Intervalo de actualización**: 5 s, 10 s (por defecto), 30 s o 1 min.
   - **Idioma de los nombres de funciones**: los nombres se asignan al añadir
     un medidor, en este idioma.
3. Ejecute **Probar los medidores**: cada dirección indica si se ha leído,
   con la potencia medida, o por qué no (sin respuesta, usuario o contraseña
   rechazados, no es un medidor IAMMETER).
4. Abra la pestaña **Descubrir** y añada sus medidores.

Los monofásicos y trifásicos se reconocen solos. Un medidor se identifica por
su número de serie: si su dirección IP cambia, introduzca la nueva, el
dispositivo y su historial siguen siendo los mismos.

## Los dispositivos en Gladys

Un dispositivo por medidor. Cada medidor tiene:

- **Potencia** (W): con signo, positiva cuando la casa toma de la red,
  negativa cuando le envía (excedente solar). En un trifásico, la suma de las
  fases (o el total neto cuando el medidor lo da).
- **Índice de importación** (kWh): la energía tomada de la red. Es el índice
  que la pestaña de energía de Gladys convierte en consumo y coste.
- **Índice de exportación** (kWh): la energía enviada a la red, mostrada como
  índice de exportación a la red (nunca contada como consumo).

Un monofásico añade **Tensión** (V) y **Corriente** (A). Un trifásico añade,
para las fases A, B y C: **Potencia fase** A, B, C, **Tensión fase** A, B, C
y **Corriente fase** A, B, C.

Las potencias se envían a Gladys en cada lectura cuando cambian; índices,
tensiones y corrientes como máximo una vez por minuto; cada valor de nuevo
tras 30 min sin cambios. Un medidor que no responde a tres lecturas seguidas
muestra la insignia «inaccesible»; sus valores se mantienen.

La frecuencia y el factor de potencia no tienen unidad ni tipo en Gladys:
están en el widget y en las salidas de la acción de escena.

## Widget del panel

**IAMMETER en directo** muestra un medidor: su **Potencia** en un indicador (a
la derecha cuando la casa toma de la red, a la izquierda cuando le envía),
los índices de **Importación** y **Exportación**, y una lista con la tensión,
corriente, potencia y factor de potencia de cada **Fase**, la **Frecuencia**
de la red y si el medidor responde. Ajustes: el medidor (vacío: el primero) y
**Ocultar el detalle de las fases**.

## Escenas

### Disparadores

- **El medidor deja de responder**: un medidor no ha respondido a tres
  lecturas seguidas (corte de luz, Wi-Fi perdido).
- **El medidor vuelve a responder**: se lee de nuevo.
- **Se pierde una fase**: la tensión de una fase de un medidor trifásico baja
  de 100 V. Variables: la fase (A, B o C) y su tensión.
- **Una fase vuelve**: la tensión de una fase perdida vuelve a superar 180 V.

Cada uno puede limitarse a un medidor, y los de fase a algunas fases. Nada se
dispara en la primera lectura tras un arranque o una pérdida de contacto.

### Acciones

- **Leer un medidor IAMMETER**: lee el medidor ahora y pasa a las acciones
  siguientes su potencia, índices de importación y exportación, tensión
  (media de las fases), frecuencia y factor de potencia. Falla si el medidor
  no responde.

### Ideas de escenas

- Recibir un mensaje cuando se pierde una fase de la casa, y cuando vuelve.
- Poner en marcha el lavavajillas cuando la potencia lleva un rato negativa
  (excedente solar), con el disparador de función de Gladys sobre
  **Potencia**.
- Enviarse cada noche la frecuencia y el factor de potencia con **Leer un
  medidor IAMMETER**.

## Solución de problemas

- **«Usuario o contraseña rechazados»**: introduzca los de la página web del
  medidor (abra `http://<IP del medidor>` en un navegador para comprobarlos).
- **«Sin respuesta»**: compruebe la dirección IP, que el medidor tiene
  corriente y está en la misma red que Gladys. La integración funciona en un
  contenedor con red en puente: el medidor debe ser accesible desde el equipo
  de Gladys.
- **«No es un medidor IAMMETER»**: la dirección responde, pero no como un
  medidor (otro dispositivo, o un puerto que no es el del medidor).
- Ejecute **Probar los medidores** tras cada cambio y lea los registros de la
  integración (`LOG_LEVEL=debug` para ver cada lectura).

## Límites

- Solo la API local (`/api/monitor`, o `/monitorjson` en firmware antiguo).
  No se usan MQTT, Modbus TCP ni la nube de IAMMETER.
- El medidor se consulta al ritmo elegido; la documentación de IAMMETER no da
  límite para la API local, 5 s es el intervalo más corto ofrecido.
- El índice de exportación se muestra como exportación a la red: un medidor
  que mide un inversor solar en lugar de la acometida no se cuenta como
  producción.
- No se leen la potencia ni la energía reactivas de los trifásicos.
- Sin relación con IAMMETER.
