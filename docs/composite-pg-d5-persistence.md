# D5 — Persistencia y conciliación

La reserva lee la política desde un directorio separado del registro, verifica el pin y la aprobación con D4, adquiere el bloqueo común y comprueba consumos existentes. Revalida la política y la vigencia antes de escribir y sincronizar el consumo con creación exclusiva. Rechaza directorios anidados y archivos enlazados o fuera de límites. Un error posterior a la adquisición conserva el bloqueo para revisión.

`reviewCompositeD5PersistedReconciliation` carga el bloqueo y el consumo del disco, recompone la aprobación histórica y verifica la firma de recuperación con D4. La ausencia de consumo es una condición de interrupción. Los registros malformados se rechazan. El resultado no autoriza liberar el bloqueo. La función no escribe ni elimina registros.

Estas primitivas requieren directorios protegidos por el operador. El pin independiente, la protección efectiva de ancestros y ACL, la resistencia ante carreras, la prevención de retroceso de política, la durabilidad de metadatos y la autenticidad completa del historial siguen pendientes. La admisión física permanece deshabilitada. Consulta la [integración D5](composite-pg-d5-integration.md) para la validación y las condiciones pendientes.
