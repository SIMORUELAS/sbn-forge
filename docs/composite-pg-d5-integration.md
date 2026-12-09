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

## Actualizar y validar el worktree Windows

Usa el worktree existente en una sesión Windows PowerShell 5.1 x64 **sin elevar**. El ZIP review y sus fixtures necesitan .NET Framework 4.8. Antes de ejecutar este procedimiento, confirma en el PR el SHA de la revisión, ya que un avance posterior de la rama no forma parte de la revisión aprobada.

```powershell
Set-Location -LiteralPath 'C:\PROYECTOS WEB 2026\SBN\sbn-forge-d5-pr2'
if (@(git status --porcelain).Count -ne 0 -or $LASTEXITCODE -ne 0) { throw 'Worktree no limpio' }
if ((git branch --show-current) -ne 'feature/d5-postgresql-lab' -or $LASTEXITCODE -ne 0) { throw 'Rama inesperada' }
git fetch origin feature/d5-postgresql-lab
if ($LASTEXITCODE -ne 0) { throw 'Fetch falló' }
$ExpectedCommit = Read-Host 'SHA completo revisado del PR #2'
if ($ExpectedCommit -notmatch '^[a-f0-9]{40}$' -or (git rev-parse FETCH_HEAD) -ne $ExpectedCommit -or $LASTEXITCODE -ne 0) {
    throw 'La rama remota no coincide con la revisión aprobada'
}
git merge --ff-only $ExpectedCommit
if ($LASTEXITCODE -ne 0) { throw 'El worktree no admite fast-forward' }
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci falló' }

# Conserva esta tabla vacía para software y fixtures. Para revisar el paquete,
# rellena los cuatro campos tras completar la verificación siguiente.
$Package = @{}
.\scripts\validate-forge-d5.ps1 -ExpectedCommit $ExpectedCommit @Package
```

El script conserva `jest.json` y `review.json` con sus SHA-256. Ejecuta ESLint, las suites D5, los casos ZIP del repositorio y una prueba nativa de que no se puede renombrar un directorio mientras se conserva su handle. En modo paquete agrega el inventario D2. Si se requiere inventario del host, el mismo script admite `-ObserveHost` en una sesión elevada separada, sin parámetros de paquete y sin ejecutar npm ni Jest.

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

   Usa esta tabla en el paso consolidado anterior. El script vuelve a comparar el hash sobre el mismo flujo que extrae.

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
