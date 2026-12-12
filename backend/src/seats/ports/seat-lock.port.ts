/** Token de inyección del puerto (arquitectura hexagonal ligera, spec §1). */
export const SEAT_LOCK_PORT = Symbol('SEAT_LOCK_PORT');

/** Consulta de bloqueos temporales de asientos, independiente del almacenamiento. */
export interface SeatLockPort {
  /**
   * Número de bloqueos vigentes por vuelo. El mapa contiene todos los ids pedidos
   * (0 si no tienen bloqueos); una lista vacía no consulta el almacenamiento.
   */
  countActiveLocks(flightIds: readonly string[]): Promise<Map<string, number>>;
}
