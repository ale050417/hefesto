import 'package:flutter/material.dart';

/// Un módulo del panel (los mismos que el menú lateral de la web).
class AdminModuleInfo {
  const AdminModuleInfo({
    required this.key,
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.group,
    required this.permission,
    required this.route,
  });

  final String key;
  final String title;
  final String subtitle;
  final IconData icon;
  final String group;

  /// Módulo de permisos del servidor (`PERM_MODULES`): se muestra solo si el
  /// usuario tiene `ver` sobre él. Null = no depende de un permiso: lo ve todo
  /// el equipo (el Asistente IA, igual que en el menú de la web).
  final String? permission;
  final String route;
}

/// ¿Le aparece [m] a esta persona en "Más"? [can] es `MeInfo.can`.
bool moduleVisible(
  AdminModuleInfo m,
  bool Function(String module, String action) can,
) => m.permission == null || can(m.permission!, 'ver');

/// Orden y agrupación = sidebar de la web.
const adminModules = <AdminModuleInfo>[
  AdminModuleInfo(
    key: 'consultas',
    title: 'Consultas',
    subtitle: 'Lo que pregunta la gente, con precio y mensaje listo',
    icon: Icons.forum_rounded,
    group: 'Ventas',
    permission: 'consultas',
    route: '/admin/m/consultas',
  ),
  AdminModuleInfo(
    key: 'clientes',
    title: 'Clientes',
    subtitle: 'Compras, nivel y contacto',
    icon: Icons.groups_rounded,
    group: 'Ventas',
    permission: 'clientes',
    route: '/admin/m/clientes',
  ),
  AdminModuleInfo(
    key: 'produccion',
    title: 'Cola de impresión',
    subtitle: 'Qué se imprime y en qué orden',
    icon: Icons.print_rounded,
    group: 'Producción',
    permission: 'produccion',
    // Es la tercera pestaña del panel: desde "Más" se salta a ella (no se
    // abre una segunda copia encima).
    route: '/admin/cola',
  ),
  AdminModuleInfo(
    key: 'filamentos',
    title: 'Filamentos',
    subtitle: 'Stock, carga y ajustes',
    icon: Icons.donut_large_rounded,
    group: 'Producción',
    permission: 'filamentos',
    route: '/admin/m/filamentos',
  ),
  AdminModuleInfo(
    key: 'fallas',
    title: 'Impresiones fallidas',
    subtitle: 'Registro de piezas perdidas',
    icon: Icons.report_problem_rounded,
    group: 'Producción',
    permission: 'fallas',
    route: '/admin/m/fallas',
  ),
  AdminModuleInfo(
    key: 'arreglos',
    title: 'Arreglos',
    subtitle: 'Lo que hay que arreglar o mejorar',
    icon: Icons.build_rounded,
    group: 'Producción',
    permission: 'arreglos',
    route: '/admin/m/arreglos',
  ),
  AdminModuleInfo(
    key: 'productos',
    title: 'Productos',
    subtitle: 'Catálogo, precios y fotos',
    icon: Icons.inventory_2_rounded,
    group: 'Catálogo',
    permission: 'productos',
    route: '/admin/m/productos',
  ),
  AdminModuleInfo(
    key: 'categorias',
    title: 'Categorías',
    subtitle: 'Orden y estructura de la tienda',
    icon: Icons.category_rounded,
    group: 'Catálogo',
    permission: 'productos',
    route: '/admin/m/categorias',
  ),
  AdminModuleInfo(
    key: 'resenas',
    title: 'Reseñas',
    subtitle: 'Aprobar u ocultar lo que dejan los clientes',
    icon: Icons.reviews_rounded,
    group: 'Catálogo',
    permission: 'resenas',
    route: '/admin/m/resenas',
  ),
  AdminModuleInfo(
    key: 'descuentos',
    title: 'Descuentos',
    subtitle: 'Cupones y promociones',
    icon: Icons.local_offer_rounded,
    group: 'Crecimiento',
    permission: 'descuentos',
    route: '/admin/m/descuentos',
  ),
  AdminModuleInfo(
    key: 'recompensas',
    title: 'Recompensas',
    subtitle: 'Puntos y beneficios',
    icon: Icons.card_giftcard_rounded,
    group: 'Crecimiento',
    permission: 'recompensas',
    route: '/admin/m/recompensas',
  ),
  AdminModuleInfo(
    key: 'reportes',
    title: 'Reportes',
    subtitle: 'Ventas, productos y consumo',
    icon: Icons.insights_rounded,
    group: 'Análisis',
    permission: 'reportes',
    route: '/admin/m/reportes',
  ),
  AdminModuleInfo(
    key: 'ganancias',
    title: 'Ganancias y socios',
    subtitle: 'Reparto de lo que se gana',
    icon: Icons.account_balance_wallet_rounded,
    group: 'Análisis',
    permission: 'ganancias',
    route: '/admin/m/ganancias',
  ),
  AdminModuleInfo(
    key: 'calculadora',
    title: 'Calculadora 3D',
    subtitle: 'Costo y precio de una pieza',
    icon: Icons.calculate_rounded,
    group: 'Análisis',
    permission: 'calculadora',
    route: '/admin/m/calculadora',
  ),
  // Asistente IA con saldo (pedido de Agustín, 2026-12-11: tenerlo también
  // en la app). Sin permiso: lo ve todo el equipo; quien no tiene saldo
  // asignado ve el aviso adentro.
  AdminModuleInfo(
    key: 'ia',
    title: 'Asistente IA',
    subtitle: 'Claude, para lo que necesites',
    icon: Icons.auto_awesome_rounded,
    group: 'Sistema',
    permission: null,
    route: '/admin/m/ia',
  ),
  AdminModuleInfo(
    key: 'configuracion',
    title: 'Configuración',
    subtitle: 'Negocio, tienda y contacto',
    icon: Icons.settings_rounded,
    group: 'Sistema',
    permission: 'config',
    route: '/admin/m/configuracion',
  ),
  AdminModuleInfo(
    key: 'auditoria',
    title: 'Auditoría',
    subtitle: 'Quién hizo qué y cuándo',
    icon: Icons.fact_check_rounded,
    group: 'Sistema',
    permission: 'auditoria',
    route: '/admin/m/auditoria',
  ),
];
