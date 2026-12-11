# D5-R a D8-R — Laboratorio PostgreSQL remoto compartido

Base `4253ad5abd51e7c8afd9c00d9326c1185a45a5c2`. Este perfil no cambia los contratos de la instancia local de C1–C10 y D1–D5 ni sustituye el PR #3. El laboratorio remoto tiene como único destino `sbn_forge_composite_test` y como única identidad de ejecución `sbn_forge_composite_runner`.

## D5-R y D6-R — Configuración y evidencia

Configura `createRemoteLabProfile(input, caPem)` desde un canal administrativo, con:

- `mode: 'shared-remote'`, `database: 'sbn_forge_composite_test'` y `user: 'sbn_forge_composite_runner'`.
- `host` para el nombre DNS de la conexión o una IP que conste en el SAN del certificado, `address` para la IP de sesión esperada, `port`, `serverVersion` para el `server_version_num` exacto de PostgreSQL 15 o 16 y `systemIdentifier` como cadena decimal.
- Una CA obtenida y verificada por un canal independiente. Usa el objeto `connection` sin URL ni parámetros capaces de sobrescribir su configuración TLS. Mantén cualquier contraseña fuera de los parámetros versionados y omite credenciales, conexiones completas y cadenas de autenticación de las evidencias.

El objeto usa TLS 1.2 como mínimo, valida la cadena contra la CA y comprueba el host original con el verificador de Node. Una IP de conexión exige un SAN IP válido. Si el certificado no cubre el destino, debe corregirse el nombre o el certificado por el canal administrativo.

El DBA obtiene `system_identifier` mediante la consulta administrativa existente a `pg_control_system()` y firma el objeto de evidencia Ed25519, con el pin de su clave obtenido por un canal separado. No se concede esa función al runner. Posteriormente `sessionSql` solo consulta la sesión propia y `pg_stat_ssl`. El operador pasa el cliente pg ya conectado a `inspectRemoteSession`, junto con evidencia firmada de un DBA que haya correlacionado ese PID y hora de inicio con rol, base y versión TLS. La función ejecuta solo la consulta fija y verifica las opciones de conexión y el socket del mismo cliente antes y después. El ancla del DBA se toma de la configuración de la autoridad. La observación solo se admite dentro de 60 segundos. El módulo no abre conexiones ni despacha SQL arbitrario.

Para reservar una preparación, configura fuera de la petición el perfil, `approvedCidrs`, el ancla administrativa, el pin D4 y los directorios de política y ledger. Usa un ledger reservado para este destino, protegido administrativamente y fuera del host evaluado, jamás el ledger de la instancia local. La evidencia previa debe confirmar ausencia de la base y los tres roles, y un inventario sin conflictos. El objeto firmado usa el propósito `forge-remote-administrative-observation-v1` y vincula el hash del perfil, identificador de instancia, versión, dirección, puerto, estado de recuperación y fecha. D4 exige una segunda clave para aprobar `prepare`. El hash del estado vincula la evidencia, el perfil, los hashes de SQL y las reglas HBA en orden, calculados por `createRemoteProvisioningContract`. Se conserva el literal de recurso D4 `forge-cluster-55439` como identificador de formato legado, no como puerto remoto. El propósito `forge-shared-remote-preparation-v1` y el perfil en el hash impiden trasladar la aprobación entre arquitecturas. D5 consume una sola vez esa autorización y conserva el bloqueo ante errores. La protección contra restauraciones del ledger debe verificarse en el despliegue. La reserva no autoriza ejecutar SQL.

## D7-R — Instalación controlada posterior

Solo para el DBA autorizado, después de verificar el destino y la aprobación fuera de este software. Las cuatro fases exigen `psql -X -v ON_ERROR_STOP=1 -v forge_system_identifier=<ID-aprobado>`. El valor procede de una aprobación independiente vigente. No debe inferirse del servidor al que casualmente se conectó psql. El control se ejecuta antes de cambios o revisión en cada archivo.

1. Revisa `01-closed-database.sql` y el estado firmado. En una futura ejecución autorizada, crea los tres roles NOLOGIN sin contraseñas, crea la base cerrada con propietario NOLOGIN `sbn_forge_owner` y revoca PUBLIC. `CREATE DATABASE` va fuera de transacción. Si falla entre fases, conserva la evidencia y concilia el estado parcial sin reintentos ni DROP automáticos.
2. Revisa el resultado comprometido desde una sesión independiente. Verifica orden y alcance HBA con el administrador del servidor antes de considerar la apertura. `02-open-for-dba.sql` es una transición aparte y mantiene los roles FORGE sin LOGIN ni CONNECT al concluir.
3. `03-schema.sql` comprueba la base antes de crear `product_hub` con el propietario NOLOGIN. Concede solo CONNECT y USAGE a los futuros usuarios. Las migraciones y permisos de datos serán nuevos expedientes limitados al esquema, sin membresía del propietario para los usuarios de ejecución.
4. `04-review.sql` reúne atributos, ausencia de contraseñas, membresías, privilegios de base y esquema, funciones sensibles y órdenes HBA sin publicar verificadores ni opciones HBA. Usa el reconocimiento C8 y los criterios de base C9 con una política remota más restrictiva para creación de esquemas. Audita además privilegios de objetos y columnas, funciones SECURITY DEFINER, propietarios y privilegios por defecto antes de cualquier activación.
5. La activación de credenciales requiere aprobación independiente posterior y evidencia actual del HBA efectivo y ACL. Mantén al propietario NOLOGIN. El SQL de esta entrega carece de una transición LOGIN y no contiene material de credenciales.

## D8-R — HBA, TLS y límites

Inserta únicamente bajo un cambio posterior autorizado el bloque que produce `createRemoteHbaPlan`, antes de cualquier regla general que pudiera coincidir (incluidos archivos incluidos). Las primeras líneas permiten solo `hostssl`, base del laboratorio, roles admin/runner y CIDR aprobados con SCRAM-SHA-256. Las siguientes rechazan esos roles y el propietario para todas las demás conexiones TCP IPv4, IPv6 y locales, incluyendo las entradas especiales para replicación física. Comprueba que ningún bloque anterior los admita, que el bloque compilado no tenga errores y que el orden efectivo sea el publicado. Propietario, admin y runner quedan sin superusuario, replicación ni BYPASSRLS.

Un `CONNECT` SQL efectivo heredado de PUBLIC en otra base no se elimina sin cambiar su ACL. En su lugar exige denegación efectiva en HBA para los roles FORGE y evidencia tras la eventual recarga. Las pruebas negativas, autorizadas por separado, deben intentar únicamente autenticación controlada, nunca SQL destructivo. No usar roles de producción ni permitir fallback a otra base. El runner de pruebas futuro debe usar el perfil fijo del laboratorio, verificar sesión en el cliente que conserva y recibir únicamente permisos de operación revisados. La certificación abre conexiones únicamente dentro de contenedores sin red externa ni puertos publicados.

Conservar el límite propuesto de 2 sesiones admin, 3 runner y los defaults de timeout y memoria. Los GUC modificables por usuario no son cuotas de seguridad. Una protección de disponibilidad del host requiere una política independiente y la evaluación de carga del servidor compartido.

## D8-R.C1 — Certificación reproducible

[Revisión GitHub #6304791884](https://github.com/SIMORUELAS/sbn-forge/pull/4#pullrequestreview-6304791884). Ejecuta `bash scripts/certify-forge-remote.sh <directorio-vacío>` en Linux con Docker, Node Linux y dependencias del repositorio instaladas. Usa la imagen Docker oficial fijada por digest y un contenedor nuevo con `--network none`. El proceso Node interno exige que PID 1 sea PostgreSQL, que todas las interfaces sean de loopback y que el identificador coincida con el capturado por el harness. Los certificados y secretos efímeros quedan dentro del contenedor, que se elimina al salir. El directorio de salida contiene los resultados SQL, el informe JSON y `SHA256SUMS`.

Los cuatro scripts se ejecutaron con `psql -X -v ON_ERROR_STOP=1` sobre PostgreSQL **16.16**. Se comprobó rechazo explícito de instancia y base equivocadas, que una base cerrada no acepta conexión, que la revocación PUBLIC se comprometió antes de abrir y que los tres roles permanecen NOLOGIN y sin contraseña al finalizar la apertura inicial. Una interrupción después del COMMIT de los roles dejó el estado parcial intacto. Reintentar el script sobre ese estado se rechazó. El harness saneó exclusivamente sus propios fixtures antes de repetir desde cero.

PostgreSQL 16.16 presentó `EXECUTE` para `pg_control_system()` por defecto a través de PUBLIC. El script 03 ahora revoca dentro de la nueva base la ejecución por PUBLIC de las funciones sensibles enumeradas. Las consultas de privilegios comprobaron base, esquema, tabla, secuencia, columna, funciones y grant options. Se concedió temporalmente un segundo privilegio de lista con grant option dentro de una transacción para comprobar que el resultado es disyuntivo, y se revirtió. Las pruebas ejecutaron operaciones de lectura o creación negativas como runner y obtuvieron `42501`.

Sobre PostgreSQL 16, `04-review.sql` usa `rule_number` y `file_name` para identificar el orden real de evaluación que describe el parser. En PostgreSQL 15 usa el archivo principal y `line_number`; ambos caminos SQL se ejecutaron, el de compatibilidad en PostgreSQL **15.20**. La matriz TLS/HBA completa se ejecutó en 16.16. En 16 se incluyó un archivo de reglas FORGE antes de las entradas generales. Una edición deliberada sin recarga cambió el resultado del parser, mientras la conexión real siguió denegada con las reglas cargadas.

| Conexión al contenedor PG16 | Resultado efectivo |
| --- | --- |
| IP aprobada con TLS y SCRAM | Admitida |
| DNS que coincide con SAN | Admitida |
| Usuario legítimo de `portal_fixture` | Admitido |
| Sin TLS, origen fuera del CIDR, FORGE a `portal_fixture` o `postgres` | Rechazadas, `28000` |
| Replicación física y acceso del propietario NOLOGIN | Rechazados, `28000` |
| Replicación en base | Rechazada, `42501` |
| Contraseña incorrecta | Rechazada, `28P01` |
| SAN incorrecto o CA ajena | Rechazados por Node TLS |
| HBA general añadido al disco y sin recarga | Acceso FORGE externo rechazado, `28000` |

El cliente pg real verificó TLS con la CA de la prueba y correlacionó el socket y la sesión con evidencia firmada por un DBA en otra conexión. Se rechazaron una firma manipulada, una observación vencida y la reutilización de evidencia en otro backend. Pruebas Jest consumieron reservas válidas de cada dominio por separado y rechazaron las firmas cruzadas usando el mismo literal legado D4, la misma política y distintos hashes de estado. El despliegue debe mantener ledgers y respaldos independientes.

D9-R reutiliza el contrato de ensayo C10 mediante `createRemoteRehearsalContract`, que exige perfil exacto, esquema `product_hub`, datos sintéticos, transacción y rollback. En el contenedor se creó y pobló una tabla sintética después de una concesión temporal en la misma transacción. El rollback eliminó la tabla y la concesión. El ejecutor C10 local conserva su límite y la integración remota no ofrece una vía de ejecución.

### Validación desde el directorio oficial, con restauración automática

PowerShell 5.1 x64, repositorio limpio y situado en `feature/studio-core-02`. Debe haber Node/npm y dependencias instaladas. Para repetir también la certificación real desde Windows, el mismo procedimiento usa WSL con Docker accesible y Node Linux disponible; el daemon debe poder montar la ruta oficial. No se crea un worktree.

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
$expected = Read-Host 'SHA completo del PR remoto'
if ($expected -notmatch '^[a-fA-F0-9]{40}$' -or $head -ine $expected) { throw 'SHA inesperado' }
$report = Join-Path $env:TEMP ("forge-remote-c1-{0}.json" -f [Guid]::NewGuid())
$oldWslEnv = $env:WSLENV
try {
    git switch --detach $expected
    if ($LASTEXITCODE -ne 0) { throw 'Falló git switch' }
    npm.cmd run lint
    if ($LASTEXITCODE -ne 0) { throw 'Falló ESLint' }
    npm.cmd test -- --runTestsByPath tests/studio-composite-pg-remote-lab.test.js --json "--outputFile=$report"
    $testExit = $LASTEXITCODE
    if (Test-Path -LiteralPath $report) { Get-FileHash -LiteralPath $report -Algorithm SHA256 }
    if ($testExit -ne 0) { throw 'Fallaron pruebas' }
    $env:FORGE_C1_OUTPUT = Join-Path $env:TEMP ("forge-remote-native-{0}" -f [Guid]::NewGuid())
    $env:WSLENV = (@($oldWslEnv, 'FORGE_C1_OUTPUT/p') | Where-Object { $_ }) -join ':'
    wsl.exe --exec bash scripts/certify-forge-remote.sh
    if ($LASTEXITCODE -ne 0) { throw "Revisar evidencia en $env:FORGE_C1_OUTPUT" }
    Get-Content -LiteralPath (Join-Path $env:FORGE_C1_OUTPUT 'SHA256SUMS')
} finally {
    $env:WSLENV = $oldWslEnv
    Remove-Item Env:FORGE_C1_OUTPUT -ErrorAction SilentlyContinue
    git switch $official
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo restaurar la rama oficial, revisa el árbol' }
}
```

### Evidencias y condiciones de salida

ESLint y 12 pruebas de la suite afectada pasaron. También pasaron las 14 comprobaciones de la matriz de conexión PG16, el aprovisionamiento, los controles SQL y el rollback. El informe de Windows todavía requiere ejecución local. Los resultados SQL, el informe JSON y las sumas verificadas están en [evidencias de C1](evidence/remote-c1/SHA256SUMS). Evidencia de compatibilidad PG15 en Codex, SHA-256 `9218d198bc96373a4916af78c4d6ad1741489d28bda288d9deb4db24eda57712`.

Antes de tocar el servidor real quedan pendientes la aprobación de perfil, CA, SAN, identidad y origen de red; el inventario independiente y la custodia del ledger; el orden HBA efectivo y el expediente de cada transición; y la autorización expresa de preparación, apertura y activación. Toda conexión, recarga y modificación de esta certificación ocurrió en Docker desechable.
