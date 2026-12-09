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

## Validación local consolidada

Desde una copia limpia con las dependencias instaladas mediante `npm ci`, utiliza Windows PowerShell 5.1 x64 y el SHA de la revisión que quieras comprobar.

```powershell
.\scripts\validate-forge-d5.ps1 -ExpectedCommit <SHA>
```

La opción `-ObserveHost`, ejecutada en una sesión elevada aparte, recopila sin ejecutar npm ni Jest la observación de volumen, listener, servicios, cuenta y ACL. No crea recursos ni realiza una sonda con el token del runner. Una ausencia constatada es evidencia de inventario.

Para revisar una distribución independiente, obtén el ZIP AMD64 y su SHA-256 a partir de fuentes del proveedor autenticadas de forma independiente. Conserva evidencia del origen, versión y publicación del checksum. Consulta el nivel de parche de PostgreSQL 15 al momento de la revisión. Ejecuta la revisión de paquete en una sesión sin elevación. Usa `-PackageRoot ''` si el archivo contiene directamente `bin/`, o indica el nombre del directorio superior publicado por el proveedor.

```powershell
.\scripts\validate-forge-d5.ps1 -ExpectedCommit <SHA> -PackagePath 'C:\Downloads\postgresql-binaries.zip' -ProviderSha256 <SHA256> -ExpectedRelease '15.20' -PackageRoot 'pgsql'
```

El script valida el hash y extrae el mismo flujo de bytes abierto en modo de lectura compartida. Solo admite rutas relativas controladas, con límites de tamaño, número de entradas y expansión. Crea archivos nuevos ordinarios en un directorio temporal con ACL explícita para el usuario actual. Revisa los ejecutables y DLL inmediatas mediante D2, y compara la versión declarada en el recurso PE de `postgres.exe` con la solicitada. Un recurso PE y un hash suministrado requieren corroboración externa del proveedor. La disponibilidad de la versión 15.20 y su checksum oficial para Windows no pudieron verificarse desde Codex, donde el proxy devolvió HTTP 403 en los sitios de PostgreSQL y EDB.

El informe y, cuando se ejecuta la validación de software, el resultado Jest quedan en el directorio de evidencia indicado al final. La extracción exitosa se retira tras el inventario. Ante un error puede quedar una extracción parcial en ese directorio. Mantén el área temporal dentro del perfil controlado por el operador y revisa los restos antes de eliminarlos. La comprobación de rutas y la ACL explícita no certifican la protección de los ancestros contra sustitución concurrente. Ningún ejecutable del ZIP se inicia.

## Transición al laboratorio físico

Objetivo: PostgreSQL 15 actualizado en `127.0.0.1:55439`, raíz `C:\SBN_FORGE_TEST` y datos en `C:\SBN_FORGE_TEST\data`. Identidad Windows `SBNForgePgTest`, administrador SQL `sbn_forge_admin`, runner restringido `sbn_forge_composite_runner`, base `sbn_forge_composite_test`, esquema `product_hub`, SCRAM-SHA-256, datos sintéticos y arranque sin registro de servicio. La instancia existente `postgresql-x64-15` en 5432 queda fuera del laboratorio.

1. **Distribución.** Confirmar disponibilidad, checksum autenticado, procedencia del proveedor, política vigente de parches, dependencias transitivas y procedencia de las DLL que resolverá Windows.
2. **Autorización y almacenamiento.** Una autoridad independiente debe proteger, distribuir y actualizar el pin de la política vigente. Verificar ACL del almacén y de sus ancestros, resistencia a sustituciones y retrocesos, durabilidad de metadatos ante pérdida de energía y autenticidad del historial. Conciliar registros legados antes de adoptar un registro común.
3. **Preparación.** Obtener autorización expresa para crear la cuenta local deshabilitada y la cuarentena. Verificar SID, grupos efectivos, derechos del token y ACL, luego volver a observar el estado y el puerto. El script consolidado solo recopila observaciones.
4. **Inicialización y arranque.** Usar los contratos C5 para aprobar cada transición por separado. Comprobar directorio de datos vacío, configuración SCRAM, identidad de proceso, ruta y hash del binario, correlación SQL y listener único en loopback. No usar la instancia existente como sustituto.
5. **Reconciliación.** D5 lee el bloqueo y su consumo del disco y los entrega al contrato D4 para validar la conciliación histórica. Un consumo ausente, error, interrupción o estado incierto conserva el bloqueo. La revisión no libera el recurso ni borra identificadores. Hace falta una decisión independiente basada en observación física reciente, persistida en un almacén protegido, antes de definir cualquier liberación.

## Evidencia de esta revisión en Linux

- ESLint de todo el repositorio pasó. Jest ejecutó 60 pruebas (49 D4 por la reutilización del contrato y 11 D5, incluidas las seis pendientes). Cero fallos y cero omitidas.
- SHA-256 del JSON Jest de esa ejecución: `7ed0db947e5b4002498ff5aa65d7cca1e662f1a53e9f2a59ce478db46714fc5c`.
- PowerShell 7.7.1 analizó el script sin errores. La función de extracción se ejercitó separadamente en Linux con ZIP sintéticos: extracción válida, checksum incorrecto, traversal, colisión de mayúsculas, duplicados, flujo NTFS y nombre de dispositivo. Se sustituyó únicamente la comprobación de unidad y ancestros NTFS en ese arnés.
- Windows PowerShell 5.1, ACL NTFS, inventarios Windows, el ZIP real y el arranque PostgreSQL quedaron sin ejecutar en Codex.
