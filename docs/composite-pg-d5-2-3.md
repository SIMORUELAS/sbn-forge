# D5.2–D5.3 — Distribución, staging y admisión a preparación

Base `4253ad5abd51e7c8afd9c00d9326c1185a45a5c2`. Su árbol `a890d2dc47e5e1a6fb2d3e8ca046d02f8add0adc` coincide con `7dbc6aa6d283da5e9dc7e0bd7fdc060987026224`. Para ese candidato el operador reportó Windows con código 0 y SHA-256 del informe `F1FE35543F7B5EA8925ADD9F80FB7E0212D00ACD930193464872079F9A44C5A0`. El JSON original no se inspeccionó en esta revisión.

## D5.2 — Admisión del artefacto

La consulta HTTPS a la política de versiones PostgreSQL y al listado EDB devolvió 403 en el túnel del entorno. El espejo oficial mostró el tag `REL_15_20` (`6a84c5137e820f46f0123276f546eec5b9a56e70`). El tag identifica fuentes y no confirma el último parche publicado, un ZIP AMD64 ni su SHA-256. No se descargó un paquete real.

Desde una red aprobada, sigue el [procedimiento D5.1.4](composite-pg-d5-integration.md) para determinar el parche soportado en la página oficial, obtener del proveedor el enlace al ZIP y conseguir el mismo digest desde un canal autenticado independiente de la descarga. Conserva los documentos originales o el manifiesto firmado, comprueba la firma con una clave verificada fuera de ese canal y registra su SHA-256. El checkpoint administrativo solo acepta URL HTTPS del proveedor configurado, una URL de evidencia distinta de la de descarga, un SHA-256 y el hash del expediente. Un segundo revisor verifica el expediente antes de firmar el estado. La firma del checkpoint vincula esa evidencia y no autentica por sí sola al proveedor. Sin referencia verificable, no se publica un checkpoint de preparación.

`scripts/forge-pg-d5-sealed-staging.ps1` inspecciona de solo lectura un `bin` ya sellado. Exige un revisor distinto del custodio y del runner, volumen fijo NTFS y ACL protegidas con ACE explícitas. Custodio y SYSTEM tienen control total. Revisor y runner tienen lectura y ejecución, sin permisos de modificación. El script mantiene abiertos los handles D5.1.4, revisa la identidad por volumen y archivo y compara los hashes con el inventario D2 antes del análisis de imports PE normales y diferidos. El directorio debe contener únicamente las imágenes inventariadas. El informe aporta SDDL, identidades, hashes y dependencias. Sigue siendo una observación de ACL, sin prueba de derechos efectivos, grupos, privilegios o permisos de sustitución mediante el padre. La política de custodia y las ACL de los ancestros se deben validar por separado antes de adoptar el staging.

La extracción ZIP certificada se conserva en el módulo existente y se reutiliza al validar el guard con fixtures. El modo de ZIP real conserva su bloqueo. Antes de integrar esa ruta, verificar el canal del proveedor, separación física de identidades, permisos efectivos del runner, ACL de los ancestros y condiciones de resolución de DLL. El grafo PE estático no verifica API sets, redirecciones, bibliotecas carga dinámica ni la procedencia de las imágenes realmente cargadas. Los binarios auxiliares o no firmados requieren aprobación según la política D2.

## D5.3 — Única admisión de software para preparación

`reserveCompositeD5Preparation(configuration, request)` se ejecuta en el servicio administrativo externo. Configura fuera de toda petición sus tres SIDs y claves públicas Ed25519 con huellas SPKI SHA-256, el hash del checkpoint vigente y los tres directorios administrativos. Consulta el ancla vigente por un canal independiente. No permitas que el cliente elija configuración, rutas o claves. Nunca distribuyas claves privadas a los otros dos roles.

- La autoridad verifica el expediente, firma el checkpoint vigente (`forge-d5-current-preparation-v1`) y publica su hash. El checkpoint tiene una validez máxima de 15 minutos y vincula la política D4 y la referencia del proveedor.
- El revisor produce las observaciones D2 y D3, y vincula el informe de staging de menos de 60 segundos mediante `stateHash`. La precondición es que el laboratorio todavía esté ausente. La aprobación D4 para `prepare` debe proceder de su clave y expirar a más tardar junto con el checkpoint.
- El ejecutor firma la intención `{purpose: 'forge-d5-preparation-reservation-v1', approvalHash}` con su clave, donde `approvalHash` es el SHA-256 del JSON de la aprobación D4. El software verifica los tres roles, el estado y ambas caducidades antes de consumir.
- La autoridad escribe y sincroniza primero el testigo y después el registro de reserva, usando creación exclusiva y reteniendo el bloqueo D5. Si falla cualquier escritura o sincronización no se emite un resultado de admisión. Una caída entre escrituras mantiene el testigo y bloquea reutilización. Los registros se conservan para conciliación D4/D5. No hay desbloqueo, borrado ni reintento automático.
- Los dos registros deben estar fuera del host objetivo, en dominios de restauración independientes con ancestros protegidos, retención externa y almacenamiento cuya durabilidad se haya probado. El código verifica directorios canónicos privados en una autoridad POSIX. Un retroceso individual deja el otro bloqueo e impide el consumo. Una restauración coordinada de ambos dominios o del ancla no queda cubierta por esta comprobación. Antes del despliegue, verifica protección de los ancestros, custodia de las claves y separación real de backups. Ante restauración, suspende admisión hasta reconciliar con un historial externo no reescribible.

El resultado es una **reserva para revisión D5.4**. `physicalOperationAuthorized`, `executable` y `certified` permanecen en falso. La preparación futura requiere autoridad y estado actual independientes, consumo confirmado en ambos dominios y aprobación expresa de la transición. Objetivo de esa preparación: `C:\SBN_FORGE_TEST`, datos en `data`, cuenta `SBNForgePgTest`, PostgreSQL 15 en `127.0.0.1:55439`, administrador SQL `sbn_forge_admin`, runner `sbn_forge_composite_runner`, base `sbn_forge_composite_test`, esquema `product_hub` y SCRAM-SHA-256.

## Procedimiento único Windows

Usa Windows PowerShell 5.1 x64 sin elevación y el directorio oficial. Copia el SHA completo del PR nuevo. Haz la actualización de rama únicamente con el árbol limpio.

```powershell
Set-Location -LiteralPath 'C:\PROYECTOS WEB 2026\SBN\sbn-forge-v0.1.0'
$status = @(git status --porcelain)
if ($LASTEXITCODE -ne 0 -or $status.Count -ne 0) { throw 'Copia de trabajo no limpia' }
git fetch origin feature/d5-distribution-authorization
if ($LASTEXITCODE -ne 0) { throw 'Fetch falló' }
$ExpectedCommit = Read-Host 'SHA completo del candidato'
$remoteHead = git rev-parse FETCH_HEAD
if ($LASTEXITCODE -ne 0 -or $ExpectedCommit -notmatch '^[0-9a-fA-F]{40}$' -or $remoteHead -ine $ExpectedCommit) {
    throw 'SHA inesperado'
}
git switch --detach $ExpectedCommit
if ($LASTEXITCODE -ne 0) { throw 'No se pudo actualizar el directorio oficial' }
powershell.exe -NoLogo -NoProfile -NonInteractive -File .\scripts\validate-forge-d5.ps1 -ExpectedCommit $ExpectedCommit -NativeGuardOnly
if ($LASTEXITCODE -ne 0) { throw 'Revisar review.json antes de continuar' }
```

Con un árbol sintético ya sellado por la autoridad, y solo si se han establecido esas identidades por un proceso autorizado independiente, ejecuta `forge-pg-d5-sealed-staging.ps1 -BinDirectory <ruta> -CustodianSid <SID> -RunnerSid <SID>` en un proceso fresco bajo el revisor. Guarda el JSON fuera del árbol sellado y calcula su SHA-256 con `Get-FileHash -Algorithm SHA256`. El script no crea cuentas, ACL, staging ni servicios. El workflow hospedado anterior rechazó el token elevado, como está documentado en D5.1.4. Se preservan las mismas comprobaciones y el procedimiento local no elevado. La autoridad POSIX se evalúa aparte con las pruebas de admisión.

## Evidencia de esta revisión

- Linux, ESLint aprobado. Jest pasó 19 pruebas en dos suites, siete nuevas y doce de persistencia D5 afectada. Las pruebas de la conexión D2/D3 usan informes controlados; las firmas, filesystem, exclusión, interrupción y restauración parcial se probaron con claves efímeras y archivos reales. SHA-256 de `d5-2-3-jest.json`: `beecf8b5130e60d3673fd126f86f88f72e40928733816aa2b89f9a9ddfbbb177`.
- PowerShell 7 en Linux analizó la sonda y compiló el guard C#. La observación NTFS nativa quedó sin ejecutar. SHA-256 de `d5-2-3-powershell.json`: `ff2bb28e57d60133346b9f9585677a4635e8277ca961ef425d9e971b69abe0ff`.
- Pendientes antes de D5.4: referencia del proveedor autenticada y parche publicado vigentes, fixture nativo con separación efectiva, inspección de resolución de DLL, despliegue y validación de la autoridad y ambos almacenes externos, aceptación del expediente y autorización física separada.

Las tres suites reutilizadas de D2, D3 y PE pasaron otras 118 pruebas. Total de esta revisión: 137 aprobadas en cinco suites (7 nuevas y 130 afectadas por integración), sin fallos. SHA-256 de `d5-2-3-reused.json`: `e6a0958811f4be2bdad393ea4fe49658389e8a679e0fc52b8bb1ee87be448a14`.
