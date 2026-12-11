# D5-R a D8-R — Laboratorio PostgreSQL remoto compartido

Base `4253ad5abd51e7c8afd9c00d9326c1185a45a5c2`. Este perfil no cambia los contratos de la instancia local de C1–C10 y D1–D5 ni sustituye el PR #3. El laboratorio remoto tiene como único destino `sbn_forge_composite_test` y como única identidad de ejecución `sbn_forge_composite_runner`.

## D5-R y D6-R — Configuración y evidencia

Configura `createRemoteLabProfile(input, caPem)` desde un canal administrativo, con:

- `mode: 'shared-remote'`, `database: 'sbn_forge_composite_test'` y `user: 'sbn_forge_composite_runner'`.
- `host` para el nombre DNS de la conexión o una IP que conste en el SAN del certificado, `address` para la IP de sesión esperada, `port`, `serverVersion` para el `server_version_num` exacto de PostgreSQL 15 o 16 y `systemIdentifier` como cadena decimal.
- Una CA obtenida y verificada por un canal independiente. Usa el objeto `connection` sin URL ni parámetros capaces de sobrescribir su configuración TLS. Mantén cualquier contraseña fuera de los parámetros versionados y omite credenciales, conexiones completas y cadenas de autenticación de las evidencias.

El objeto usa TLS 1.2 como mínimo, valida la cadena contra la CA y comprueba el host original con el verificador de Node. Una IP de conexión exige un SAN IP válido. Si el certificado no cubre el destino, debe corregirse el nombre o el certificado por el canal administrativo.

El DBA obtiene `system_identifier` mediante la consulta administrativa existente a `pg_control_system()` y firma el objeto de evidencia Ed25519, con el pin de su clave obtenido por un canal separado. No se concede esa función al runner. Posteriormente `sessionSql` solo consulta la sesión propia y `pg_stat_ssl`. El operador pasa la fila y el socket TLS del mismo cliente a `reviewRemoteSession`, junto con evidencia firmada de un DBA que haya correlacionado ese PID y hora de inicio con rol, base y versión TLS. La observación solo se admite dentro de 60 segundos. El módulo no abre conexiones ni ejecuta consultas.

Para reservar una preparación, configura fuera de la petición el perfil, `approvedCidrs`, el ancla administrativa, el pin D4 y los directorios de política y ledger. Usa un ledger reservado para este destino, protegido administrativamente y fuera del host evaluado, jamás el ledger de la instancia local. La evidencia previa debe confirmar ausencia de la base y los tres roles, y un inventario sin conflictos. El objeto firmado usa el propósito `forge-remote-administrative-observation-v1` y vincula el hash del perfil, identificador de instancia, versión, dirección, puerto, estado de recuperación y fecha. D4 exige una segunda clave para aprobar `prepare`. El hash del estado vincula la evidencia, el perfil, los hashes de SQL y las reglas HBA en orden, calculados por `createRemoteProvisioningContract`. Se conserva el literal de recurso D4 `forge-cluster-55439` como identificador de formato legado, no como puerto remoto. El propósito `forge-shared-remote-preparation-v1` y el perfil en el hash impiden trasladar la aprobación entre arquitecturas. D5 consume una sola vez esa autorización y conserva el bloqueo ante errores. La protección contra restauraciones del ledger debe verificarse en el despliegue. La reserva no autoriza ejecutar SQL.

## D7-R — Instalación controlada posterior

Solo para el DBA autorizado, después de verificar el destino y la aprobación fuera de este software:

1. Revisa `01-closed-database.sql` y el estado firmado. En una futura ejecución autorizada, crea los tres roles NOLOGIN sin contraseñas, crea la base cerrada con propietario NOLOGIN `sbn_forge_owner` y revoca PUBLIC. `CREATE DATABASE` va fuera de transacción. Si falla entre fases, conserva la evidencia y concilia el estado parcial sin reintentos ni DROP automáticos.
2. Revisa el resultado comprometido desde una sesión independiente. Verifica orden y alcance HBA con el administrador del servidor antes de considerar la apertura. `02-open-for-dba.sql` es una transición aparte y mantiene los roles FORGE sin LOGIN ni CONNECT al concluir.
3. `03-schema.sql` comprueba la base antes de crear `product_hub` con el propietario NOLOGIN. Concede solo CONNECT y USAGE a los futuros usuarios. Las migraciones y permisos de datos serán nuevos expedientes limitados al esquema, sin membresía del propietario para los usuarios de ejecución.
4. `04-review.sql` reúne atributos, ausencia de contraseñas, membresías, privilegios de base y esquema, funciones sensibles y órdenes HBA sin publicar verificadores ni opciones HBA. Usa el reconocimiento C8 y los criterios de base C9 con una política remota más restrictiva para creación de esquemas. Audita además privilegios de objetos y columnas, funciones SECURITY DEFINER, propietarios y privilegios por defecto antes de cualquier activación.
5. La activación de credenciales requiere aprobación independiente posterior y evidencia actual del HBA efectivo y ACL. Mantén al propietario NOLOGIN. El SQL de esta entrega carece de una transición LOGIN y no contiene material de credenciales.

## D8-R — HBA, TLS y límites

Inserta únicamente bajo un cambio posterior autorizado el bloque que produce `createRemoteHbaPlan`, antes de cualquier regla general que pudiera coincidir (incluidos archivos incluidos). Las primeras líneas permiten solo `hostssl`, base del laboratorio, roles admin/runner y CIDR aprobados con SCRAM-SHA-256. Las siguientes rechazan esos roles y el propietario para todas las demás conexiones TCP IPv4, IPv6 y locales, incluyendo las entradas especiales para replicación física. Comprueba que ningún bloque anterior los admita, que el bloque compilado no tenga errores y que el orden efectivo sea el publicado. Propietario, admin y runner quedan sin superusuario, replicación ni BYPASSRLS.

Un `CONNECT` SQL efectivo heredado de PUBLIC en otra base no se elimina sin cambiar su ACL. En su lugar exige denegación efectiva en HBA para los roles FORGE y evidencia tras la eventual recarga. Las pruebas negativas, autorizadas por separado, deben intentar únicamente autenticación controlada, nunca SQL destructivo. No usar roles de producción ni permitir fallback a otra base. El runner de pruebas futuro debe usar el perfil fijo del laboratorio, verificar sesión en el cliente que conserva y recibir únicamente permisos de operación revisados. Las pruebas de esta entrega no abren conexiones PostgreSQL.

Conservar el límite propuesto de 2 sesiones admin, 3 runner y los defaults de timeout y memoria. Los GUC modificables por usuario no son cuotas de seguridad. Una protección de disponibilidad del host requiere una política independiente y la evaluación de carga del servidor compartido.

## Validación única desde Windows PowerShell 5.1 x64

Con la copia oficial limpia y dependencias instaladas, usa el SHA del PR remoto:

```powershell
Set-Location -LiteralPath 'C:\PROYECTOS WEB 2026\SBN\sbn-forge-v0.1.0'
$status = @(git status --porcelain)
if ($LASTEXITCODE -ne 0 -or $status.Count -ne 0) { throw 'Árbol no limpio' }
git fetch origin feature/remote-postgres-lab
if ($LASTEXITCODE -ne 0) { throw 'Falló git fetch' }
$head = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw 'Falló git rev-parse' }
$expected = Read-Host 'SHA completo del PR remoto'
if ($expected -notmatch '^[a-fA-F0-9]{40}$' -or $head -ine $expected) { throw 'SHA inesperado' }
git switch --detach $expected
if ($LASTEXITCODE -ne 0) { throw 'Falló git switch' }
npm.cmd run lint
if ($LASTEXITCODE -ne 0) { throw 'Falló ESLint' }
$report = Join-Path $env:TEMP ("forge-remote-{0}.json" -f [Guid]::NewGuid())
npm.cmd test -- --runTestsByPath tests/studio-composite-pg-remote-lab.test.js tests/studio-composite-pg-d5-persistence.test.js tests/studio-composite-pg-d1-database.test.js --json "--outputFile=$report"
$testExit = $LASTEXITCODE
if (Test-Path -LiteralPath $report) { Get-FileHash -LiteralPath $report -Algorithm SHA256 }
if ($testExit -ne 0) { throw 'Fallaron pruebas' }
Get-ChildItem -LiteralPath .\scripts\sql\forge-remote -Filter '*.sql' | Get-FileHash -Algorithm SHA256
```

En Linux pasaron ESLint y 37 pruebas dirigidas de tres suites. Se usaron fixtures TLS y de sesión, claves efímeras y un registro real temporal con consumo concurrente. SHA-256 del informe Jest: `f45b17f601c5726045505cc3293cce4cd68d3d770c3f64873fac5a28cf71937b`. Los hashes de los scripts quedan vinculados al contrato de aprovisionamiento. No se probó SQL contra un motor, conectividad al servidor identificado, orden HBA efectivo, validación en Windows ni activación de usuarios.
