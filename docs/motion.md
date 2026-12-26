# Mapa de luces de HartNet

Entra en **HartNet → Mapa de luces** desde Home Assistant. El mapa se abre en simulación. Puedes diseñar posiciones y previsualizar un programa sin activar la salida.

![Pista de ejemplo con cuatro PAR, dos Sentinel y dos Kinta](images/motion.png)

## Prueba local

Con el entorno de desarrollo de HartNet instalado, ejecuta `.venv/bin/python scripts/motion_demo.py` desde la raíz del repositorio y abre [la demo en español](http://127.0.0.1:8188/stage?lang=es). La demo bloquea la salida y guarda las ediciones del mapa en `data/motion-demo/demo.stage.json`. Prueba **Programas → Barrido doble → Simular**. Los tres pasos combinan el zoom y el movimiento de las cabezas con cambios de color en las otras seis luces.

El ejemplo usa un único universo U2 en una dirección local de prueba. Los números siguientes son una propuesta para este montaje. Comprueba la numeración de universos del nodo antes de usar el patch real.

| Equipo | Modo | Direcciones de inicio |
| --- | --- | --- |
| 4 × SlimPAR Q12 ILS | 9 canales | 001, 010, 019, 028 |
| 2 × Sentinel Wash Q7Z ILS | 14 canales | 037, 051 |
| 2 × Kinta FX ILS | 9 canales | 065, 074 |

En **Vincular** puedes descargar los [tres perfiles](../apps/hartnet/hartnet/static/chauvet-ils.json) para importarlos en la biblioteca. Añade los equipos en HartNet y vincula S1 y S2 a las Sentinel de 14 canales. Si cambia el patch, recarga el mapa y revisa las vinculaciones.

## Un plano por zona o por universo

1. Pulsa **Nuevo plano**, escribe un nombre y define el ancho y el fondo en metros. Empieza en blanco o elige **Sala con cuatro paredes** e indica la altura.
2. Marca un universo para incluir todos sus equipos actuales. Puedes desmarcar luces, combinar varios universos o dejar el plano vacío. **Equipos** permite revisar esta selección más adelante. Los equipos nuevos del patch se añaden manualmente a los planos que tengan una selección guardada.
3. Cambia de plano con el selector superior. El ejemplo **Terraza** comparte dos SlimPAR con **Pista principal**. Cada plano guarda su propia distribución, calibración, posiciones y programas. Una luz compartida sigue siendo el mismo equipo físico. Guarda la posición antes de cambiar de plano si quieres conservar tu mezcla.
4. Pulsa **Dibujar**. En **Pared** o **Tramo**, toca los dos extremos o arrastra. En **Zona**, **Marco**, **Aro** o **Triángulo**, marca dos esquinas. En **Torre**, toca el punto de apoyo. Ajusta las medidas, la altura y, cuando corresponda, selecciona montaje suspendido o apoyado en suelo.
5. Para modificar o quitar el aro de una instalación anterior, entra en **Dibujar → Editar** y toca el borde del aro. También puedes usar la lista de elementos. **3D** permite revisar el resultado. Las estructuras son referencias visuales. No calculan colisiones ni cambian la calibración de las luces.
6. **Espacio** permite renombrar, exportar o eliminar el plano abierto. Si ya había un plano en la versión 0.6, se mantiene con el ID `main` y el aro original pasa a ser un elemento editable. Exporta los planos por separado antes de cambiar de versión.

![Plano de ejemplo con paredes, truss apoyado y tramo suspendido](images/terrace.png)

## Dibuja y calibra

1. En **Espacio** introduce las medidas en metros. La demo parte de una sala de 12 × 8 m, un truss circular de 6 m de diámetro a 4,6 m y dos ejes de giro a 4 m. Son valores de ejemplo. **Dibujar** permite trazar rectángulos o elipses para la cabina, la pista y otras zonas.
2. En **2D** el origen está arriba a la izquierda. X aumenta a la derecha, Y hacia abajo y Z mide la altura desde el suelo. En **3D** arrastra para girar la cámara. Usa Mayús y arrastra para desplazar la vista.
3. Elige **S1 → Calibrar → Suspendido ↓** para el truss. Mide X, Y y la altura del centro de giro de la cabeza. Repite con S2. También puedes elegir **Suelo ↑** o **Pared**. En pared, ajusta el rumbo del eje. Introduce la orientación y comprueba las inversiones de pan y tilt.
4. Para afinar la orientación, usa **Calcular con punto medido** con la macro desactivada. Introduce las coordenadas de una marca alejada del eje y los valores de pan y tilt de 16 bits con los que el haz llega a esa marca. Verifica el resultado en otros puntos. La calibración conserva los valores DMX de las posiciones guardadas. Revísalas si cambias el montaje.
5. Selecciona una cabeza o **Ambas** y toca un punto. Las coordenadas del panel permiten ajustar X, Y, Z y la transición. Usa Z = 0 para el suelo. Con el mapa enfocado, las flechas desplazan el destino 5 cm, o 50 cm con Mayús. En **Movimiento** están los dos ejes completos, la velocidad, las macros y el apagado durante el movimiento. El perfil evita los valores de reinicio del canal 13.

La apertura estimada del haz interpola de 27° a 5° en el recorrido del zoom. El diámetro se calcula perpendicular al eje del haz. La proyección y los colores son orientativos. No hay seguimiento físico, simulación de destellos, trayectorias de macros ni representación de rayos láser. Consulta la [ficha de la Sentinel](https://www.chauvetdj.com/products/sentinel-wash-q7z-ils/) y su [tabla DMX](https://www.chauvetdj.com/wp-content/uploads/2026/02/Sentinel_Wash_Q7Z_ILS_UM_Rev2-1.pdf#page=16).

## Combina luces y guarda posiciones

- Toca el marcador o la etiqueta de una luz. **Luces** también permite encontrarla por nombre, universo y dirección. Hasta que uses **Ubicar**, los marcadores se distribuyen automáticamente. Indica X, Y y Z o marca la ubicación en 2D.
- Los controles dependen del perfil. Para el [SlimPAR](https://www.chauvetdj.com/wp-content/uploads/2022/05/SlimPAR_Q12_ILS_UM_Rev4.pdf#page=13) ajusta RGB, ámbar e intensidad. Para el [Kinta](https://www.chauvetdj.com/wp-content/uploads/2022/05/Kinta_FX_ILS_UM_ML6_Rev5.pdf#page=20) selecciona un programa o sus efectos manuales. Revisa los canales independientes de láser, motor y estrobo antes de enviar. El dimmer no anula todos los efectos.
- **Enviar cambios** aplica únicamente lo editado en la luz seleccionada. **Guardar posición** conserva las Sentinel que haya en el plano, hasta dos. En un plano sin cabezas, marca al menos una luz. Para añadir otros equipos, selecciónalos en el mapa y marca **Incluir otras luces** al guardar. Cada equipo marcado aporta todos sus canales editables, incluidos ceros. Puedes incluir hasta 30 equipos adicionales por posición.
- **Programas** encadena posiciones con fundido, espera y repetición. Los controles adicionales se aplican al inicio del paso. Si omites una luz, mantiene su último estado. Para terminar una macro, incluye explícitamente el modo manual en el paso siguiente.
- **Espacio → Exportar mapa** guarda una copia aparte del patch. Al importar se eliminan los vínculos de las dos cabezas. Los marcadores y equipos adicionales conservan sus identificadores. Compruébalos antes de volver a vincular.

## Home Assistant y salida real

El editor forma parte de la app. Para usar las acciones, actualiza también la integración y reinicia Home Assistant. La edición y **Simular** no activan la salida. Para ejecutar una posición o programa, confirma **Vincular** en el plano y activa la salida en HartNet tras revisar equipos, direcciones y efectos. El envío desde el mapa pide confirmación. Las automatizaciones ejecutan directamente las acciones configuradas.

| Acción | Parámetros |
| --- | --- |
| `hartnet.recall_position` | `position` con el ID de la posición y `transition` opcional en segundos |
| `hartnet.play_program` | `program` con el ID del programa |
| `hartnet.stop_program` | Sin parámetros obligatorios con una sola instalación |

Para indicar el plano en `recall_position` o `play_program`, usa el campo opcional `plan` con el identificador de **Espacio**. Si lo omites, se usa `main`. El editor muestra primero el ID del plano y después el de la posición o programa, separados por una barra. Solo puede ejecutarse un programa DMX a la vez por instalación. Cambiar de plano no lo interrumpe.

Copia el ID que aparece al editar la posición o el programa. Si tienes varias instalaciones, indica también `config_entry_id`. Cerrar el navegador no detiene un programa ejecutado por HartNet. **Detener** cancela los pasos siguientes. Se mantienen el destino actual, la transición en curso y los efectos activos. Una orden manual a un participante interrumpe la secuencia. Reiniciar la app conserva los últimos destinos sin reanudar la secuencia.
