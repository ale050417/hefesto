/// Avisos en vivo del servidor (Supabase Realtime Broadcast, 2026-12-18).
/// Mismos nombres que la web (`src/core/realtime/topics.ts`). El aviso no trae
/// datos: solo dice "algo cambió" y la pantalla pide lo nuevo a la API, con la
/// sesión y los permisos de siempre.
const pingEvent = 'changed';

/// Llegó un mensaje al chat de una consulta.
String consultaTopic(String inquiryId) => 'hefesto-consulta-$inquiryId';
