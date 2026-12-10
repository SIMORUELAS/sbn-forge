# D5 — Integración del laboratorio PostgreSQL

Base revisada: `feature/studio-core-02`, commit `5ca83ff05e38500b6e3b79626b1cc2c10746784f`.

| Bloque | Componentes reutilizables | Límite de la evidencia |
| --- | --- | --- |
| C4 | Inventario administrativo local, revisión de planes y evidencias | La presencia de un recurso o una firma declarada no verifica acceso efectivo ni autoridad. |
| C5 | Observación de paquetes, políticas NTFS, plan de cuarentena y contratos de [inicialización](composite-pg-c5d-initialization-admission.md) y [arranque](composite-pg-c5e-startup-admission.md) | Las transiciones son sintéticas. El creador de cuarentena y la sonda nativa quedan fuera de este flujo. |
| C6 | Inventario nativo de listener, cuenta, proceso y binario, más descriptor de atestación SQL | La observación nativa es de solo lectura. La correlación SQL y proceso sigue pendiente. |
| C7 | Plan SQL de creación y configuración de la base | El contrato y la reconciliación sintética no ejecutan DDL. |
| C8 | Contrato de rol inicialmente `NOLOGIN` sin contraseña | La creación y la activación son fases distintas. La simulación no cambia credenciales. |
| C9 | Contratos de catálogo y marcador, descriptores de consultas y concesiones | La revisión declarada y las simulaciones no verifican concesiones reales. |
| C10 | Revisión de conexión y credenciales, ensayo HTTP y ensayo de exclusión sobre archivos temporales | La revisión se mantiene separada del SQL y HTTP reales. |
| D1 | Composición de aislamiento, base cerrada y conciliación histórica | Las observaciones declaradas no certifican aislamiento del catálogo ni admiten ejecución. |
| D2 | Revisión de distribución y seguridad, inventario nativo de PE AMD64, SHA-256 y firma de EXE y DLL inmediatas | Inventario operativo de solo lectura. Quedan pendientes procedencia independiente, cierre transitivo de dependencias y nivel de parche autenticado. |
| D3 | Contratos de entorno, cuarentena y evidencia firmada de preparación | Falta verificar identidad y ACL efectivas mediante canal independiente. |
| D4 | Política y firmas Ed25519 por operación, ensayo de reserva y contrato de recuperación | El pin y el estado declarados no constituyen una autoridad física. |
| D5 | Inventario Windows de solo lectura, extracción en área temporal y revisión del registro persistente | El ZIP real, el almacén administrativo y la ejecución física siguen pendientes de validación. |

C5, C7, C8, C9, C10 y D4 contienen variantes históricas de reserva o consumo. D5 reutiliza el espacio global de D4, `forge-cluster-55439.lock` y `authorization-UUID.json`, y rechaza archivos de formatos anteriores o desconocidos. No se migró ningún historial. Los colectores D5 reutilizan inventarios C4 y D2. Los contratos de inicialización y arranque siguen en C5 y la conciliación D5 vuelve a utilizar la comprobación criptográfica de D4 con los registros leídos del disco.

## Validación Windows de D5.1.4

La certificación independiente del candidato se ejecuta en GitHub Actions al publicar un commit en `feature/d5-postgresql-lab`. El workflow usa Windows PowerShell 5.1 x64 y exige NTFS fijo y un proceso sin elevación conforme al validador. El artefacto `d5-native-<SHA>` conserva `review.json`, `review.sha256` y el log cuando el validador pudo iniciarse. Si el runner incumple algún requisito antes de generar el informe, conserva un informe del workflow marcado `not-approved` y el log del validador. Ese resultado no sustituye una ejecución nativa aprobada.

Si se requiere una ejecución local adicional, usa únicamente `C:\PROYECTOS WEB 2026\SBN\sbn-forge-v0.1.0`. En PowerShell 5.1 x64 sin elevación, con una copia limpia ya posicionada en el SHA exacto del candidato, ejecuta:

```powershell
Set-Location -LiteralPath 'C:\PROYECTOS WEB 2026\SBN\sbn-forge-v0.1.0'
$ExpectedCommit = Read-Host 'SHA completo del candidato en el PR #2'
powershell.exe -NoLogo -NoProfile -NonInteractive -File .\scripts\validate-forge-d5.ps1 -ExpectedCommit $ExpectedCommit -NativeGuardOnly
$exitCode = $LASTEXITCODE
Write-Host "Código de salida de la validación: $exitCode"
```

Comprueba que el informe corresponda al SHA del candidato, `result` y `archiveChecks.nativeStatus` indiquen `passed`, y se hayan validado la matriz, la extracción protegida y las seis filas de `zipMoves`. Las tres filas `all-released` deben mostrar `outcome: moved` y Win32 0. Conserva el SHA-256 y el informe aunque la ejecución falle. Este modo omite npm y Jest. El modo paquete permanece bloqueado antes de acceder al ZIP real.

### Obtención y verificación del ZIP

1. Desde una red aprobada, consulta la [política de versiones de PostgreSQL](https://www.postgresql.org/support/versioning/) y la [página oficial de Windows](https://www.postgresql.org/download/windows/). Sigue su enlace al distribuidor y localiza el archivo **ZIP de binarios para Windows x86-64**, no el instalador. Anota el nombre exacto, versión, URL final HTTPS y fecha.
2. Obtén el SHA-256 del **mismo artefacto** directamente de un canal autenticado del proveedor, separado del archivo descargado. Si el proveedor ofrece un manifiesto firmado, verifica su firma con la clave o certificado cuya huella hayas confirmado fuera del canal de descarga. Si ofrece el hash por soporte oficial, conserva la respuesta autenticada y haz que un segundo revisor lo compare con el nombre y la versión exactos. Un checksum de terceros, una firma del instalador o un hash calculado a partir del propio ZIP quedan fuera de este procedimiento. Si falla el acceso o no hay un SHA-256 oficial verificable, detén la revisión de paquete.
3. Descarga únicamente el ZIP identificado por esa evidencia. Guarda el archivo en una ruta local fija NTFS, fuera de la instalación existente. Antes de abrirlo, compara el SHA-256 en Windows:

   ```powershell
   $PackagePath = Read-Host 'Ruta absoluta local del ZIP verificado por el proveedor'
   $ProviderSha256 = Read-Host 'SHA-256 oficial comprobado por el segundo revisor'
   if ($ProviderSha256 -notmatch '^[a-fA-F0-9]{64}$' -or
       (Get-FileHash -LiteralPath $PackagePath -Algorithm SHA256).Hash -ine $ProviderSha256) {
       throw 'El SHA-256 no coincide con el publicado para ese archivo'
   }
   $Package = @{
       PackagePath = $PackagePath
       ProviderSha256 = $ProviderSha256
       ExpectedRelease = (Read-Host 'Versión PostgreSQL 15.x del ZIP aprobado')
       PackageRoot = (Read-Host 'Directorio superior publicado, vacío si bin está en la raíz')
   }
   ```

   Conserva estos datos para la revisión posterior. El modo paquete permanece bloqueado en D5.1.2. Los casos sintéticos siguen verificando el hash sobre el mismo flujo que extrae el módulo.

El espejo oficial de Git confirmó el tag de código fuente `REL_15_20` (`6a84c5137e820f46f0123276f546eec5b9a56e70`). Eso no confirma que exista el ZIP 15.20 ni que sea el parche publicado más reciente. En Codex, las consultas de sólo lectura a PostgreSQL y a la [página de binarios de EDB](https://www.enterprisedb.com/download-postgresql-binaries) recibieron HTTP 403 del túnel CONNECT. No se obtuvo el checksum oficial ni se descargó un paquete.

### Controles de extracción, versiones y dependencias

- Se valida el índice completo del ZIP antes de escribir. Se rechazan escapes, ADS, rutas ambiguas de Windows, nombres reservados, alias de mayúsculas, duplicados, colisiones archivo/directorio, entradas especiales y expansiones fuera de los límites. Se crean archivos nuevos en un directorio temporal vacío. El script utiliza la ACL del área de evidencia de esta ejecución, evita modificar ACL existentes y comprueba su propietario, herencia y ACE antes de extraer.
- En Windows se abren handles de lectura sin compartir escritura ni borrado para el origen, sus ancestros, los ancestros del staging y el directorio de binarios durante el inventario. Se rechazan puntos de reanálisis por handle. La protección presupone un perfil local controlado y no constituye aislamiento frente a otro proceso del mismo usuario, un administrador o el kernel. Ante fallo se conserva el material parcial para revisión.
- D2 verifica SHA-256, arquitectura AMD64 y firma de los seis ejecutables (`postgres`, `initdb`, `pg_ctl`, `pg_controldata`, `psql`, `pg_isready`) y de las DLL inmediatas de `bin`. Los seis recursos de producto deben coincidir en texto y numéricamente con la versión solicitada. El [recurso upstream](https://github.com/postgres/postgres/blob/REL_15_20/src/port/win32ver.rc) coloca el parche en el tercer componente (`major,0,minor,0`). Una distribución con metadatos distintos o ausentes queda pendiente de revisión.
- El analizador PE vuelve a verificar los hashes de D2 y recorre las tablas de importaciones directas y diferidas de cada imagen inventariada, incluidas las DLL que puedan aportar dependencias transitivas. Informa las referencias externas. Esta inspección estática no demuestra cómo resuelve Windows los API sets, los exports reenviados, los manifiestos SxS ni las llamadas dinámicas de PostgreSQL.
- Antes de habilitar un lanzador, prepara un árbol binario y de librerías controlado por administradores y de sólo lectura para el runner. Verifica los DLL candidatos del sistema contra el `System32` real. Arranca por ruta absoluta con un directorio de trabajo controlado y un entorno mínimo sin rutas de escritura del runner en `PATH`. Revisa las librerías de extensión habilitadas y las rutas de búsqueda de PostgreSQL. En una futura ejecución **autorizada**, comprueba la procedencia de cada imagen realmente cargada desde la creación del proceso, incluida la ejecución hija, y bloquea ubicaciones ajenas a los directorios aprobados mediante la política de control de aplicaciones del host. Un ajuste de `PATH` o un inventario estático por sí solos no autorizan el lanzamiento.

## Transición al laboratorio físico

Objetivo: PostgreSQL 15 actualizado en `127.0.0.1:55439`, raíz `C:\SBN_FORGE_TEST` y datos en `C:\SBN_FORGE_TEST\data`. Identidad Windows `SBNForgePgTest`, administrador SQL `sbn_forge_admin`, runner restringido `sbn_forge_composite_runner`, base `sbn_forge_composite_test`, esquema `product_hub`, SCRAM-SHA-256, datos sintéticos y arranque sin registro de servicio. La instancia existente `postgresql-x64-15` en 5432 queda fuera del laboratorio.

1. **Distribución.** Confirmar disponibilidad, checksum autenticado, procedencia del proveedor, política vigente de parches, dependencias transitivas y procedencia de las DLL que resolverá Windows.
2. **Autorización y almacenamiento.** Una autoridad independiente debe proteger, distribuir y actualizar el pin de la política vigente. Verificar ACL del almacén y de sus ancestros, resistencia a sustituciones y retrocesos, durabilidad de metadatos ante pérdida de energía y autenticidad del historial. Conciliar registros legados antes de adoptar un registro común.
3. **Preparación.** Obtener autorización expresa para crear la cuenta local deshabilitada y la cuarentena. Verificar SID, grupos efectivos, derechos del token y ACL, luego volver a observar el estado y el puerto. El script consolidado solo recopila observaciones.
4. **Inicialización y arranque.** Usar los contratos C5 para aprobar cada transición por separado. Comprobar directorio de datos vacío, configuración SCRAM, identidad de proceso, ruta y hash del binario, correlación SQL y listener único en loopback. No usar la instancia existente como sustituto.
5. **Reconciliación.** D5 lee el bloqueo y su consumo del disco y los entrega al contrato D4 para validar la conciliación histórica. Un consumo ausente, error, interrupción o estado incierto conserva el bloqueo. La revisión no libera el recurso ni borra identificadores. Hace falta una decisión independiente basada en observación física reciente, persistida en un almacén protegido, antes de definir cualquier liberación.

## Confianza inicial y recuperación del registro

1. **Antes de crear la raíz.** Designa una autoridad administrativa y una de revisión independientes del runner. Fuera del worktree y de `C:\SBN_FORGE_TEST`, la autoridad mantiene claves Ed25519 privadas bajo su control y publica la política D4 inicial con sus claves públicas, operaciones, alcance y caducidad. El segundo revisor coteja huellas SPKI SHA-256 y confirma el SHA-256 de la representación UTF-8 de `JSON.stringify` de la política D4. Los firmantes y sus claves nunca se derivan de un ZIP, un archivo de petición o un ledger nuevo.
2. **Ancla de actualidad.** Publica en un repositorio administrativo externo con historial retenido la revisión monotónica, el pin vigente y su predecesor. El operador obtiene la última revisión por un canal ya autenticado, verifica su continuidad y mantiene el pin anclado fuera del host del runner. Se rechaza un dato desactualizado, sin conexión a la autoridad vigente, con revisión inferior o con transición no aprobada. D5 comprueba el pin recibido contra el contenido actual y lo relee antes de consumir. Restaurar simultáneamente la política y el pin externo seguiría siendo posible si el canal administrativo no cumple estas condiciones.
3. **Primer acto.** La autorización inicial `prepare` debe estar vinculada al inventario recién observado, al recurso `forge-cluster-55439` y a un UUID. Reserva y consume ese permiso en el **almacén administrativo externo ya establecido y protegido**, antes de cualquier cambio en el host objetivo. La preparación permanece bloqueada hasta que exista un mecanismo verificado para ese consumo y su conciliación. La raíz de pruebas no puede autorizar su propia creación.
4. **Protección persistente.** Los ejecutores solo podrán usar un ledger protegido, con identidad administrativa exclusiva, ACL y ancestros sin reparse verificados, protección frente a eliminación, confirmación de durabilidad de datos y metadatos tras caída, y una copia externa no reescribible de la secuencia de consumos. D5 sincroniza cada archivo y no reutiliza los UUID en ese directorio. Aún no impone ACL, continuidad del almacén administrativo ni persistencia del nombre ante pérdida de energía.
5. **Interrupción.** Preserva bloqueo, consumo y salida parcial. Vincula el UUID y el resultado observado con una aprobación histórica y una firma de recuperación independiente. D5 vuelve a leer ambos archivos y rechaza cambios detectados durante la revisión. Si falta el consumo, el proceso sigue activo o el resultado es incierto, mantén el bloqueo. La liberación requiere observación física, cotejo con el historial externo y una decisión registrada por la autoridad. No se añadió liberación ni migración automática.

## Evidencia de validación

**Windows, reportada por el operador para `7f9a5f9473916ef9ad2dbc425e46c910cbc42107`.** Windows PowerShell 5.1 x64, worktree `C:\PROYECTOS WEB 2026\SBN\sbn-forge-d5-pr2`. ESLint aprobado, 11/11 D5, cero fallos, 1.544 s y worktree limpio. Acumulado informado: **710 pruebas distintas**. Las 49 pruebas D4 recertificadas en Linux no se suman otra vez. Los hashes se recibieron del operador y no se inspeccionaron independientemente los JSON originales.

- Directorio: `C:\Users\JRUELAS\AppData\Local\Temp\forge-d5-781153bc4d534060acddaeef6b17dba0`.
- `jest.json`: `1F51C167D607CC0D35D0F0768E77AA9F347ADFC4EF937D722995E48F800AD6AA`.
- `review.json`: `B1C76D591952FCE1F6A443324325E7585AD758FD0D6630B98355EEE6949454C3`.

**Continuación en Linux.** ESLint pasó. Jest aprobó 19 pruebas en dos suites: 11 D5 recertificadas por los cambios del registro y sus comprobaciones, más 8 nuevas (1 de pin actualizado y 7 de PE). Las 49 D4 quedaron fuera por ausencia de cambios en D4. PowerShell 7.7.1 analizó los tres archivos PowerShell, compiló el helper C# y aprobó 11 fixtures ZIP. La prueba nativa de handles quedó sin ejecutar en Linux. Estos casos nuevos quedan separados del acumulado Windows del operador.

- `sbn-forge-d5-pr2-jest.json`: `965d49acb759ca7b1f04b16be54f271fbf51434d29b461d76b284bad703cc6fa`.
- `sbn-forge-d5-pr2-archive.json`: `dd434d1c64a60aaed4c559f1fa5c8a58573a7e2a6d06bd369ecc0cddc697907a`.

Siguen pendientes la revisión Windows de esta nueva revisión, la adquisición y autenticación del ZIP real, la inspección física de bibliotecas cargadas, las verificaciones NTFS y la protección persistente del registro. No se crearon cuentas Windows, no se modificaron ACL existentes y no se ejecutó PostgreSQL.


## D5.1 — Protección por handles

El operador reportó que Windows PowerShell 5.1 x64 sin elevación ejecutó ESLint y aprobó 19/19 pruebas Jest en 2/2 suites en 2.472 s, sobre `e399ef4f6a2b21938afd424bdab6525fd50cc74b`. Los 11 casos ZIP llegaron al final de su secuencia. Después falló la prueba nativa con `Pinned directory could be renamed.` El proceso no completó la validación ni produjo `review.json`. Directorio reportado: `C:\Users\JRUELAS\AppData\Local\Temp\forge-d5-219cbf37fa9246e29feaa83eb7f7d8e1`. No se inspeccionaron los archivos de esa ejecución.

**Causa y corrección.** El handle anterior solicitaba únicamente `FILE_READ_ATTRIBUTES`. Los accesos a atributos no participan por sí solos en la comprobación de compartición de lectura, escritura y borrado de `CreateFileW`. Ahora se solicita además `FILE_LIST_DIRECTORY` para directorios o `FILE_READ_DATA` para archivos (ambos son el bit `0x1`). Se conserva exclusivamente `FILE_SHARE_READ`. Omitir `FILE_SHARE_WRITE` y `FILE_SHARE_DELETE` protege el objeto abierto frente a nuevas aperturas incompatibles, incluidas las que solicitan `DELETE` para renombrarlo. `FILE_FLAG_BACKUP_SEMANTICS` permite abrir directorios sujetos a los permisos del usuario. `FILE_FLAG_OPEN_REPARSE_POINT` abre el objeto final sin seguir su redirección y permite rechazarlo al inspeccionar sus atributos por handle. Cada ancestro se abre desde la raíz y permanece abierto hasta que se libera el guard. Una apertura incompatible previa hace fallar la adquisición. [CreateFileW](https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-createfilew) · [MoveFileExW](https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-movefileexw)

**Pruebas nativas.** Se mantiene la prueba original de renombrado. Las sondas usan códigos Win32 y registran las fases con el guard abierto y liberado. Exigen `ERROR_SHARING_VIOLATION` (32) para renombrar y borrar el directorio, renombrar el ancestro, renombrar o borrar el ZIP y abrirlo para escribir o borrar. La sustitución en dos pasos de un directorio depende de poder renombrar primero el original. Para la sustitución directa del archivo, se admite 32 o 5 únicamente con prueba independiente de apertura `DELETE` que devuelve 32 y éxito de esa misma sustitución tras liberar el handle. Los controles positivos extraen un ZIP y enumeran y leen su contenido con los handles abiertos. Tras liberar los handles se comprueban el renombrado, borrado y sustitución reales.

**Límites.** El guard protege los objetos abiertos y sus ancestros explícitos. No hace inmutables los hijos del staging ni controla la escritura de atributos, la seguridad del perfil o el espacio de nombres DOS. La creación de hijos sigue permitida y requiere staging privado con la ACL verificada. El hash y la extracción usan la misma secuencia abierta y el guard del ZIP permanece activo hasta cerrar esa secuencia. No hay garantía contra otro proceso de la misma identidad, un administrador, cambios fuera de los objetos retenidos o carreras después de liberar los handles. El paquete queda bloqueado si el guard o las pruebas nativas fallan. La admisión física, `initdb` y `pg_ctl` siguen bloqueados.

**Evidencia del hotfix en Linux.** ESLint aprobado. PowerShell 7.7.1 analizó los tres archivos PowerShell, compiló las dos clases C# y pasó los 11 casos ZIP portables. SHA-256 de `sbn-forge-d5-hotfix-archive.json`: `697e8d05b528409cd9042a8f84f5fc234f8e20d93ba7550bea1883efc85a96bc`. Las sondas Win32 quedaron sin ejecutar. No se repitió Jest porque sus componentes permanecieron intactos.


## D5.1.2 — Diagnóstico del segundo renombrado

En Windows, el operador volvió a obtener `Pinned directory could be renamed. Win32 0, expected ERROR_SHARING_VIOLATION (32).` para el commit `602f62bac7a170d8deb2b91dcb9a01ac73e53775`. El informe se conservó en `C:\Users\JRUELAS\AppData\Local\Temp\forge-d5-e2c7c185b56e43e5a71e1a343398925c\review.json`. SHA-256 reportado: `1E954B16C2E80C88E36230C8F8C138176ED0C9F5665BB4AB83D370DEAC82432A`. No se inspeccionó independientemente el JSON original.

La segunda ejecución refutó la suficiencia del cambio de derechos de D5.1. La causa específica del Win32 0 sigue sin confirmarse. La documentación de `CreateFileW` describe la compartición aplicable a nuevas aperturas y relaciona `DELETE` con borrado y renombrado. Eso no reemplaza comprobar el objeto, el handle vigente y el camino concreto que toma `MoveFileExW`. Además, el código anterior reutilizaba tipos cargados por nombre: una sesión que ya había ejecutado otra revisión podía conservar la implementación anterior. La nueva ejecución rechaza tipos precargados y registra los hashes de las dos fuentes compiladas. La reutilización es una posibilidad, no un diagnóstico confirmado del equipo del operador. [CreateFileW](https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-createfilew) · [MoveFileExW](https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-movefileexw)

La matriz ejecuta cuatro aperturas para **cada** tipo de objeto, archivo y directorio: atributos con solo compartir lectura (`0x80/1`), el acceso del guard (`0x81/1`), `GENERIC_READ` con solo compartir lectura (`0x80000000/1`) y el control con lectura, escritura y borrado compartidos (`0x81/7`). Usa `BACKUP_SEMANTICS | OPEN_REPARSE_POINT` (`0x02200000`). Mientras el handle retenido sigue abierto, compara aperturas `DELETE` y escritura con `MoveFileExW`. Después suelta el handle y repite un renombrado como control. Las variantes de atributos y lectura genérica son observacionales. Solo el guard de producción que devuelve 32 y el control deliberadamente permisivo que demuestra un renombrado y una sustitución válidos pueden satisfacer sus respectivas comprobaciones. El control permisivo no aprueba la protección.

Cada fila conserva los errores Win32 de apertura, atributos, identidad, ruta y operaciones. `GetFinalPathNameByHandleW` informa la ruta normalizada con GUID de volumen. `GetFileInformationByHandleEx` informa atributos, etiqueta de reanálisis, serie de volumen e ID de archivo de 128 bits. Se reabre el nombre original de forma independiente antes y después de la operación y se inspecciona el destino. Un ID retenido igual al del destino, con nombre original ausente o apuntando a otro ID, distingue un renombrado real de una sustitución. La ruta informada por un handle puede conservar el nombre abierto y los cambios pueden ocurrir entre observaciones, por lo que el ID es evidencia de detección en cada muestra. La prueba original, ejecutada después de la matriz, registra también la cadena de handles retenidos antes y después y sigue rechazando Win32 0. [Ruta por handle](https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-getfinalpathnamebyhandlew) · [FILE_ID_INFO](https://learn.microsoft.com/windows/win32/api/winbase/ns-winbase-file_id_info)

**Cómo interpretar un fallo.** Si el ID inicial no coincide, investiga la resolución de la ruta antes de interpretar el renombrado. Si `DELETE` devuelve 32 y el renombrado devuelve 0 sobre el mismo objeto, la compartición observada en la apertura directa no explica la operación de renombrado. Si ambos devuelven 0 con el acceso del guard, ese intento no impuso la exclusión esperada. Si cambian los códigos tras liberar el handle y los controles permisivos funcionan, la sonda distingue el efecto del handle de problemas de ACL o de un destino inválido. Usa los números observados, no el mensaje traducido de Windows.

**Decisión de seguridad.** D5.1.2 deshabilita la revisión del ZIP real antes de leer el archivo. La ACL de staging actual autoriza a la misma identidad que valida y extrae, de modo que otro proceso de esa identidad también podría actuar sobre rutas y objetos. Un rediseño verificable usaría un almacén administrado por una identidad separada y un extractor con derechos mínimos, con `DELETE` en el objeto y `FILE_DELETE_CHILD` en el padre fuera de las facultades de la identidad de trabajo. Si se usan operaciones relativas a handles, hay que anclar cada apertura a un directorio retenido, rechazar reparse por componente y consumir los archivos por sus propios handles, sin volver a resolver nombres absolutos para escribir o inspeccionar. Esa técnica acota las carreras de resolución, pero no impone por sí sola inmutabilidad ni separa identidades. Hace falta verificar la frontera ACL y las carreras en NTFS antes de reactivar el modo paquete. [Permisos de MoveFileExW](https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-movefileexw) · [NtCreateFile y RootDirectory](https://learn.microsoft.com/windows-hardware/drivers/ddi/ntifs/nf-ntifs-ntcreatefile)

**Evidencia disponible.** En Linux, ESLint aprobado, sintaxis PowerShell válida, compilación conjunta del C# aprobada y 11/11 casos ZIP portables. SHA-256 de `sbn-forge-d5-1-2-archive.json`: `697e8d05b528409cd9042a8f84f5fc234f8e20d93ba7550bea1883efc85a96bc`. Las sondas Win32 de D5.1.2 quedan pendientes. Jest no se repitió porque no cambiaron sus componentes.


## D5.1.3 — Sustitución del ZIP tras liberar el guard

Según la evidencia Windows inspeccionada independientemente que acompañó la solicitud, el `review.json` de `c138de6679e1adca74d25986d6e69f79c7e9cb44` tuvo SHA-256 `BB0FCE0A88CD2A56B32638173C125235A789A52AF39E4B0BD2255BB08223B07A`. Windows 10 19045.6456, NTFS, Windows PowerShell 5.1.19041.6456 x64, proceso nuevo sin elevación. Pasaron 11/11 ZIP, las ocho configuraciones y la extracción y lectura protegidas. Pasaron 10 de 11 sondas operativas y el resultado fue `not-approved`.

Para archivos y directorios, `0x80/1` y `0x81/7` permitieron renombrar. `0x81/1` y `GENERIC_READ/1` devolvieron Win32 32. Tras cerrar los handles, las ocho configuraciones permitieron renombrar. El directorio de la prueba original devolvió Win32 32 y conservó el FileId `00260000000F6FD4:0000000000000000`. La posible reutilización histórica de tipos C# sigue sin demostrarse.

El único fallo fue el reemplazo con `MOVEFILE_REPLACE_EXISTING`: Win32 32 después de liberar el guard del ZIP, aunque las aperturas WRITE y DELETE del destino devolvieron 0. En ese punto el guard exterior de directorios seguía abierto y retenía una cadena que incluía los ancestros comunes del ZIP y de su reemplazo. El guard de inventario y el del ZIP ya tenían bloques `finally`. El módulo cierra la entrada, el flujo de salida, el `ZipArchive` y el flujo de origen mediante `finally`. Cada sonda de apertura y observación cierra su propio handle antes de devolver el resultado. Las aperturas exitosas sobre el destino prueban compatibilidad para esos accesos en esos instantes. No prueban que el origen ni la operación de reemplazo encontraran los mismos recursos disponibles. [MoveFileExW](https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-movefileexw)

D5.1.3 conserva `0x81/FILE_SHARE_READ` y deja ambos guards activos durante la extracción. Prueba por separado el renombrado a un nombre libre y el reemplazo de un nombre existente, cada uno con sus propios ZIP sintéticos. Registra DELETE y WRITE de origen y destino, los códigos Win32 y las identidades físicas antes y después de cada operación. La sustitución debe bloquearse contra un destino protegido. Con solo el guard exterior activo, registra si el reemplazo se completa o si devuelve 32 con ambos archivos intactos y las aperturas independientes correctas. Ese 32 se conserva como observación, y no satisface la prueba de liberación. Después de liberar ambos guards, exige Win32 0 para el renombrado, el reemplazo con ZIP nuevos y el reemplazo del ZIP que se leyó durante la extracción. Comprueba que desaparezca el nombre de origen y su identidad pase al destino. No se añaden esperas, reintentos ni GC.

Si únicamente falla el reemplazo con el guard exterior activo, las sondas delimitan el fallo a esa configuración y operación, sin identificar por sí solas el handle interno del sistema. Si falla tras liberar ambos guards con ZIP nuevos, hay que investigar los códigos e identidades de origen y destino y posibles interferencias externas. Si con ambos guards liberados solo falla el ZIP usado en la extracción, la diferencia queda localizada en ese archivo o en su uso previo. Hasta ejecutar este nuevo commit en Windows, ninguna de esas causas queda confirmada.

En Linux pasaron ESLint, el análisis PowerShell, la compilación C# y los 11 ZIP portables. SHA-256 de `sbn-forge-d5-1-3-archive.json`: `697e8d05b528409cd9042a8f84f5fc234f8e20d93ba7550bea1883efc85a96bc`. Las sondas Win32 nuevas siguen pendientes. No se repitieron las 19 pruebas Jest. El ZIP real sigue bloqueado hasta verificar también la frontera administrativa de staging.

## D5.1.4 — Renombrado con el guard exterior activo

La evidencia Windows comunicada para D5.1.3 mostró aperturas DELETE y WRITE del origen con código 0, ambas aperturas en el destino con código 2 y renombrado con código 32. El origen retuvo su identidad y el destino permaneció ausente. La fila `rename / outer-only` acepta ese resultado únicamente con todos esos indicios. Sigue aceptando Win32 0 cuando la identidad se transfiere al destino. La observación de un bloqueo exterior no acredita la liberación: las tres filas `all-released` siguen exigiendo Win32 0. `ForgeD5PathGuard` y `0x81/FILE_SHARE_READ` se conservan.

## Secuencia para completar D5

1. **Procedencia y autenticidad.** Confirmar el binario PostgreSQL 15 AMD64 y su digest oficial por un canal independiente según el procedimiento anterior. Vincular ambos al expediente y reutilizar el inventario D2, la comprobación de versiones y el analizador PE. La descarga autenticada precede a cualquier revisión de un paquete real.
2. **Frontera de staging.** Revisar la separación entre custodia administrativa y el extractor, las ACL sobre el objeto y su padre, y las aperturas relativas a handles. Reutilizar las sondas Win32 de D5 con identidades separadas en NTFS. El modo paquete sigue bloqueado hasta verificar esa frontera de forma independiente.
3. **Almacén de autorizaciones.** Establecer la confianza inicial y el pin vigente fuera de la raíz del laboratorio. Reutilizar los contratos D4 y los consumos persistentes de D5. Verificar durabilidad, exclusión y rechazo de repetición o retroceso, además de registrar el resultado de la conciliación en el historial externo.
4. **Preparación controlada.** Reutilizar los inventarios C4/D5 y el contrato de cuarentena C5. Someter el inventario reciente, el estado del puerto y la identidad del operador a una autorización expresa consumida en el almacén externo antes de cualquier cambio en el host.
5. **Inicialización y arranque.** Reutilizar los contratos C5, C6 y D1 para autorizar por separado cada transición. Verificar en una ejecución futura autorizada la raíz, SCRAM, identidad de proceso, DLL cargadas, ausencia de servicio y listener exclusivo en loopback 55439. Este PR de validación no ejecuta PostgreSQL ni autoriza esas transiciones.

## Evidencia de D5.1.4

- En Linux pasaron ESLint, los 11 casos ZIP portables y siete comprobaciones del criterio de aceptación. Estas últimas cubrieron el resultado exacto, el rechazo de aperturas incorrectas, cambio de identidad, destino presente, Win32 5 y Win32 32 tras liberar ambos guards, y la aceptación de un movimiento exitoso. No se ejecutó Jest. SHA-256 de `d5-1-4-portable.json`: `697e8d05b528409cd9042a8f84f5fc234f8e20d93ba7550bea1883efc85a96bc`.
- El runner hospedado `windows-2022` ejecutó Windows PowerShell, pero el token era elevado. El validador rechazó la ejecución antes de las sondas y el workflow preservó evidencia `not-approved`. La corrida [48636257946](https://github.com/SIMORUELAS/sbn-forge/actions/runs/48636257946) publicó el artefacto y anotó el SHA-256 de `review.json`: `1F063A5A8455DBFCBFCFE120A9846ECB847BB03819B6BFD07C205DB48FA803F3`. El proxy de Codex bloqueó la descarga directa de los artefactos con HTTP 403. La evidencia del runner no certifica el candidato.
- Para acreditar D5.1.4 se necesita una corrida del SHA final con un token no elevado en NTFS fijo, mediante un entorno Windows compatible o el procedimiento del directorio oficial. La aprobación de esas sondas es independiente de la verificación administrativa del staging y no habilita el ZIP real.
