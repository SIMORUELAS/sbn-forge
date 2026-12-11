# D8-R.C2 — Admisión y preparación operativa

Alcance de [la revisión #6308155945](https://github.com/SIMORUELAS/sbn-forge/pull/4#pullrequestreview-6308155945). Base oficial `4253ad5abd51e7c8afd9c00d9326c1185a45a5c2`, candidato inicial `5138034357c0728423021d635030de4c30c5581e`. La [certificación C1](composite-pg-remote-lab.md) se realizó en un motor desechable desde Codex. Es una evidencia distinta de la validación que debe realizar el DBA en el servidor objetivo. Los datos específicos del servidor se configuran fuera del repositorio.

## Inventario independiente y diagnóstico TLS

1. Un DBA autorizado abre una sesión administrativa con TLS verificado y ejecuta **solo** [05-admin-inventory.sql](../scripts/sql/forge-remote/05-admin-inventory.sql) desde pgAdmin Query Tool. El único resultado es `forge_inventory`, un JSON. Guarda los bytes originales fuera de Git y calcula su SHA-256. El inventario incluye los permisos de `PUBLIC`, no consulta `pg_authid` ni devuelve opciones o mensajes HBA que puedan contener secretos. La capacidad ordinaria es una estimación que descuenta reservas y conexiones observadas.
2. Obtén la CA y el nombre certificado mediante un canal administrativo independiente. Verifica el identificador, versión exacta, IP observada y puerto contra el inventario. El alias debe aparecer en el SAN DNS, o la IP en un SAN IP. La ruta del certificado que muestra PostgreSQL es una configuración, no una prueba de vigencia ni de su cadena.
3. Construye el perfil con `createRemoteLabProfile`. En una herramienta administrativa de confianza, construye el cliente pg del DBA con `remoteDiagnosticOptions({ profile, diagnosticUser })` y la autenticación suministrada por el gestor autorizado de secretos. Usa las opciones SSL devueltas directamente y evita URLs o parámetros que puedan sobrescribirlas. Con el cliente conectado, llama a `diagnoseRemoteTls(configuration, client)` y ciérralo al terminar. El diagnóstico ejecuta un SELECT fijo sobre la sesión y el identificador de control. Comprueba CA, SAN, ventana de vigencia, identidad y versión exactas, y TLS efectivo en el mismo socket. El resultado registra la huella del certificado y sus fechas. La función no abre la conexión ni acepta un usuario FORGE. Mantén el DBA independiente y nunca concedas al runner funciones de control.
4. La evidencia administrativa firmada usa el propósito C1 `forge-remote-administrative-observation-v1`, los campos de identidad del perfil y el hash del inventario. Si existen errores HBA, discrepancia de servidor o certificado, credenciales comprometidas, rol o base en conflicto, o falta una verificación independiente, suspende la preparación. Los dos informes se archivan con hash fuera del host objetivo.

El catálogo HBA de PostgreSQL 16 ordena por `rule_number` y conserva archivo y línea. En PostgreSQL 15 el inventario usa línea y archivo principal. En 16 se muestran los archivos incluidos que aportan reglas. Los archivos vacíos o sin reglas visibles requieren inventario de archivos del DBA. Este catálogo refleja el contenido parseado en disco. `pg_conf_load_time()` es contexto y no convierte ese contenido en evidencia de las reglas efectivamente cargadas.

## HBA — revisión, cambio posterior y recuperación

- Obtén una copia protegida del archivo principal y de todos los incluidos, conservando orden, permisos, propietarios y hashes. Confirma una sesión administrativa de recuperación independiente que pueda permanecer abierta. Captura una línea base de conexión legítima de SBN PORTAL y de administración. No alteres sus reglas ni las ACL de sus bases.
- Genera el bloque de `createRemoteHbaPlan(approvedCidrs)`. Aprueba los orígenes según la dirección de cliente que PostgreSQL observó, incluida la salida NAT. Coloca ese bloque antes de toda coincidencia aplicable, incluso reglas incluidas. Comprueba que permita solamente TLS+SCRAM hacia la base FORGE para los dos logins previstos y luego rechace esos roles y el propietario en otras bases, conexiones no TLS, otros orígenes y replicación física.
- Con autorización B, el DBA publica solo el archivo revisado, conservando propietario y permisos. Revisa el parser, el número de orden, el archivo fuente y que no haya errores. No recargues con una diferencia inesperada. Registra el SHA-256 de los archivos publicados y el resultado de la inspección.
- Recarga una sola vez por el procedimiento aprobado del servidor, manteniendo la sesión de recuperación. Verifica logs administrativos y evidencia de carga. Tras la activación autorizada E, verifica mediante conexiones nuevas la admisión TLS+SCRAM autorizada y los rechazos a `postgres`, `sbn_portal_test`, otros orígenes, no-TLS y replicación. Para los destinos protegidos basta observar el rechazo de autenticación. Comprueba que SBN PORTAL y la administración siguen funcionando como en la línea base.
- Si falla una comprobación, cancela las fases siguientes. Desde la sesión de recuperación, reinstala únicamente la versión respaldada y aprobada del HBA y confirma sintaxis antes de recargar. Repite comprobaciones de conectividad legítima y conserva archivos, hashes, logs y el resultado firmado. No retires roles o bases automáticamente. Si no puede comprobarse la recuperación, mantén el incidente abierto.

En C1, `CONNECT` y `TEMPORARY` dieron verdadero por `PUBLIC` tanto en `postgres` como en el portal sintético. La denegación entre bases depende del HBA efectivo. No se declara aislamiento de ACL entre bases ni se cambia `PUBLIC` fuera del laboratorio.

## Expedientes por transición

Hay seis expedientes de `createRemoteOperationalDossiers(configuration)`. El servicio administrativo elige las rutas `A`–`F` bajo un ledger protegido y separado del dominio de recuperación del servidor y de la ruta local. Proporciona el pin de la política D4 y el pin Ed25519 del DBA como configuración independiente. Aprobar operaciones exige una segunda clave. El literal de formato de D4 conserva compatibilidad con los registros previos. La fase, perfil, artefacto y evidencia quedan vinculados en un dominio de firma nuevo.

| Fase | Artefacto vinculado | Condición para proceder y comprobación posterior |
| --- | --- | --- |
| A | SQL 01 | Base y roles ausentes. Al terminar, verificar roles NOLOGIN sin contraseñas, base cerrada, propietario fijo y ACL sin PUBLIC. |
| B | Bloque HBA exacto, UTF-8 con LF y salto final | Base cerrada y roles deshabilitados. Respaldar y revisar sintaxis y precedencia. Registrar carga y accesos legítimos. Las pruebas con roles activados llegan después de E. |
| C | SQL 02 | Evidencia de HBA cargado, ACL comprometidas y roles NOLOGIN. Abrir para el DBA aprobado y confirmar que los roles FORGE no tienen capacidad de conexión. |
| D | SQL 03 | Conexión DBA verificada a la base, roles deshabilitados y PUBLIC revocado. Crear esquema y revisar permisos mediante SQL 04. Registrar funciones sensibles y privilegios efectivos. |
| E | SHA-256 de un procedimiento de activación independiente | Permisos y HBA verificados. Aprobación separada para secretos y activación. No se ofrece script de activación en C2. Sin hash fijado por la autoridad, E permanece bloqueada. |
| F | Hash del contrato D9-R de rollback | Sesión comprobada, rechazos de conexión comprobados y plan de rollback aprobado. Sigue sin ejecutor físico. |

Antes de firmar, `bindRemoteTransition` genera el `stateHash`. La evidencia firmada por el DBA incluye `transition`, `artifactSha256`, `inventorySha256`, `observedAt`, los atributos C1 de instancia y `checks` con los campos que el expediente exige. El revisor firma la aprobación D4 correspondiente, con UUID propio y caducidad limitada por la evidencia de 60 segundos. `reserveRemoteTransition` consume de forma exclusiva en D5 y mantiene el bloqueo. Reenviar una aprobación o usarla en otra fase falla.

Después de cada fase, reconcilia con `reconcileRemoteTransition` un resultado de DBA firmado que incluya `status`, `authorizationId`, `recordHash`, `resultSha256`, `transition` y `artifactSha256`, además de la identidad y fecha. Se comprueba el bloqueo y consumo reales del expediente. Solo `completed` mantiene la fase siguiente revisable, con evidencia vigente y una nueva autorización. Para una fase antigua el DBA debe volver a observar y firmar el resultado con evidencia actual. `failed`, `interrupted` y `unknown` conservan el bloqueo y detienen la cadena. No hay liberación de locks, limpieza ni reintento automático. Verifica retención y recuperación del almacenamiento externo antes de usarlo. Una restauración conjunta de los registros y de su ancla sigue siendo una condición de incidentes que debe reconciliarse contra historia externa.

## Instalación posterior y verificación local única

Con cada expediente autorizado por separado, el DBA usa los SQL 01 a 04 y el parámetro de instancia aprobado documentado en C1. Nunca autoobtiene el pin del servidor al que piensa aplicar el cambio. Antes y después conserva inventario, hashes de scripts, HBA y resultados. Un estado parcial requiere reconciliación en el punto donde falló. No se eliminan roles, bases ni datos en este procedimiento. A–F son reservas de revisión con `physicalOperationAuthorized=false`, nunca permisos de ejecución.

Para validar el candidato local, usa PowerShell 5.1 x64 con Node/npm y las dependencias existentes. No requiere Docker ni WSL. Esta prueba local no reemplaza la evidencia C1.

```powershell
Set-Location -LiteralPath 'C:\PROYECTOS WEB 2026\SBN\sbn-forge-v0.1.0'
$official = 'feature/studio-core-02'
$status = @(git status --porcelain)
if ($LASTEXITCODE -ne 0 -or $status.Count -ne 0) { throw 'Árbol no limpio' }
$branch = git branch --show-current
if ($LASTEXITCODE -ne 0 -or $branch -ne $official) { throw 'Empieza desde la rama oficial' }
git fetch origin feature/remote-postgres-lab
if ($LASTEXITCODE -ne 0) { throw 'Falló git fetch' }
$head = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Falló git rev-parse' }
$expected = Read-Host 'SHA completo del PR #4'
if ($expected -notmatch '^[a-fA-F0-9]{40}$' -or $head -ine $expected) { throw 'SHA inesperado' }
$report = Join-Path $env:TEMP ("forge-remote-c2-{0}.json" -f [Guid]::NewGuid())
try {
    git switch --detach $expected
    if ($LASTEXITCODE -ne 0) { throw 'Falló git switch' }
    npm.cmd run lint
    if ($LASTEXITCODE -ne 0) { throw 'Falló ESLint' }
    npm.cmd test -- --runTestsByPath tests/studio-composite-pg-remote-operations.test.js tests/studio-composite-pg-d5-persistence.test.js --json "--outputFile=$report"
    $testExit = $LASTEXITCODE
    if (Test-Path -LiteralPath $report) { Get-FileHash -LiteralPath $report -Algorithm SHA256 }
    if ($testExit -ne 0) { throw 'Fallaron pruebas' }
    Get-FileHash -LiteralPath .\scripts\sql\forge-remote\05-admin-inventory.sql -Algorithm SHA256
} finally {
    git switch $official
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo restaurar la rama oficial' }
}
```

## Evidencias de C2

ESLint y 15 pruebas Jest pasaron en Linux, incluidas tres nuevas y las 12 de persistencia D5 afectadas. No se repitió la matriz C1. El inventario nuevo se ejecutó con `psql` en PostgreSQL 15.20 y 16.16 desechables sin red externa. En 16.16 se verificó un HBA con archivo incluido y se completó el diagnóstico sobre un cliente pg real con CA y SAN IP válidos, versión e identificador comprobados, y TLS 1.3. La salida SQL usa una sola sentencia sin metacomandos y la ejecución en la interfaz pgAdmin y en Windows queda pendiente. Los [JSON y sus SHA-256](evidence/remote-c2/SHA256SUMS) corresponden a esos fixtures desechables.

Antes de solicitar A, faltan el inventario y diagnóstico reales realizados por el DBA, la confirmación independiente de la CA, SAN e identidad, la custodia operativa del ledger y el expediente firmado. La activación, el acceso remoto D9-R y todos los ejecutores físicos quedan fuera de C2.
