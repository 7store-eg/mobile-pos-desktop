/* eslint-disable */
// @ts-nocheck
import { Route as rootRouteImport } from './routes/__root'
import { Route as SettingsRouteImport } from './routes/settings'
import { Route as ReturnsRouteImport } from './routes/returns'
import { Route as RepairsRouteImport } from './routes/repairs'
import { Route as DealsRouteImport } from './routes/deals'
import { Route as ReportsRouteImport } from './routes/reports'
import { Route as ProductsRouteImport } from './routes/products'
import { Route as LoginRouteImport } from './routes/login'
import { Route as DashboardRouteImport } from './routes/dashboard'
import { Route as CustomersRouteImport } from './routes/customers'
import { Route as SuppliersRouteImport } from './routes/suppliers'
import { Route as AuditLogRouteImport } from './routes/audit-log'
import { Route as DamagedGoodsRouteImport } from './routes/damaged-goods'
import { Route as InstallmentsRouteImport } from './routes/installments'
import { Route as InventoryRouteImport } from './routes/inventory'
import { Route as IndexRouteImport } from './routes/index'
import { Route as InvoicesIndexRouteImport } from './routes/invoices.index'
import { Route as InvoicesIdRouteImport } from './routes/invoices.$id'

const SettingsRoute = SettingsRouteImport.update({ id: '/settings', path: '/settings', getParentRoute: () => rootRouteImport } as any)
const ReturnsRoute = ReturnsRouteImport.update({ id: '/returns', path: '/returns', getParentRoute: () => rootRouteImport } as any)
const RepairsRoute = RepairsRouteImport.update({ id: '/repairs', path: '/repairs', getParentRoute: () => rootRouteImport } as any)
const DealsRoute = DealsRouteImport.update({ id: '/deals', path: '/deals', getParentRoute: () => rootRouteImport } as any)
const ReportsRoute = ReportsRouteImport.update({ id: '/reports', path: '/reports', getParentRoute: () => rootRouteImport } as any)
const ProductsRoute = ProductsRouteImport.update({ id: '/products', path: '/products', getParentRoute: () => rootRouteImport } as any)
const LoginRoute = LoginRouteImport.update({ id: '/login', path: '/login', getParentRoute: () => rootRouteImport } as any)
const DashboardRoute = DashboardRouteImport.update({ id: '/dashboard', path: '/dashboard', getParentRoute: () => rootRouteImport } as any)
const CustomersRoute = CustomersRouteImport.update({ id: '/customers', path: '/customers', getParentRoute: () => rootRouteImport } as any)
const SuppliersRoute = SuppliersRouteImport.update({ id: '/suppliers', path: '/suppliers', getParentRoute: () => rootRouteImport } as any)
const AuditLogRoute = AuditLogRouteImport.update({ id: '/audit-log', path: '/audit-log', getParentRoute: () => rootRouteImport } as any)
const DamagedGoodsRoute = DamagedGoodsRouteImport.update({ id: '/damaged-goods', path: '/damaged-goods', getParentRoute: () => rootRouteImport } as any)
const InstallmentsRoute = InstallmentsRouteImport.update({ id: '/installments', path: '/installments', getParentRoute: () => rootRouteImport } as any)
const InventoryRoute = InventoryRouteImport.update({ id: '/inventory', path: '/inventory', getParentRoute: () => rootRouteImport } as any)
const IndexRoute = IndexRouteImport.update({ id: '/', path: '/', getParentRoute: () => rootRouteImport } as any)
const InvoicesIndexRoute = InvoicesIndexRouteImport.update({ id: '/invoices/', path: '/invoices/', getParentRoute: () => rootRouteImport } as any)
const InvoicesIdRoute = InvoicesIdRouteImport.update({ id: '/invoices/$id', path: '/invoices/$id', getParentRoute: () => rootRouteImport } as any)

export interface FileRoutesByFullPath {
  '/': typeof IndexRoute
  '/dashboard': typeof DashboardRoute
  '/login': typeof LoginRoute
  '/products': typeof ProductsRoute
  '/reports': typeof ReportsRoute
  '/returns': typeof ReturnsRoute
  '/repairs': typeof RepairsRoute
  '/deals': typeof DealsRoute
  '/settings': typeof SettingsRoute
  '/customers': typeof CustomersRoute
  '/suppliers': typeof SuppliersRoute
  '/audit-log': typeof AuditLogRoute
  '/damaged-goods': typeof DamagedGoodsRoute
  '/installments': typeof InstallmentsRoute
  '/inventory': typeof InventoryRoute
  '/invoices/': typeof InvoicesIndexRoute
  '/invoices/$id': typeof InvoicesIdRoute
}
export interface FileRoutesByTo {
  '/': typeof IndexRoute
  '/dashboard': typeof DashboardRoute
  '/login': typeof LoginRoute
  '/products': typeof ProductsRoute
  '/reports': typeof ReportsRoute
  '/returns': typeof ReturnsRoute
  '/repairs': typeof RepairsRoute
  '/deals': typeof DealsRoute
  '/settings': typeof SettingsRoute
  '/customers': typeof CustomersRoute
  '/suppliers': typeof SuppliersRoute
  '/audit-log': typeof AuditLogRoute
  '/damaged-goods': typeof DamagedGoodsRoute
  '/installments': typeof InstallmentsRoute
  '/inventory': typeof InventoryRoute
  '/invoices': typeof InvoicesIndexRoute
  '/invoices/$id': typeof InvoicesIdRoute
}
export interface FileRoutesById {
  __root__: typeof rootRouteImport
  '/': typeof IndexRoute
  '/dashboard': typeof DashboardRoute
  '/login': typeof LoginRoute
  '/products': typeof ProductsRoute
  '/reports': typeof ReportsRoute
  '/returns': typeof ReturnsRoute
  '/repairs': typeof RepairsRoute
  '/deals': typeof DealsRoute
  '/settings': typeof SettingsRoute
  '/customers': typeof CustomersRoute
  '/suppliers': typeof SuppliersRoute
  '/audit-log': typeof AuditLogRoute
  '/damaged-goods': typeof DamagedGoodsRoute
  '/installments': typeof InstallmentsRoute
  '/inventory': typeof InventoryRoute
  '/invoices/': typeof InvoicesIndexRoute
  '/invoices/$id': typeof InvoicesIdRoute
}
export interface FileRouteTypes {
  fileRoutesByFullPath: FileRoutesByFullPath
  fileRoutesByTo: FileRoutesByTo
  fileRoutesById: FileRoutesById
}
export interface RootRouteChildren {
  IndexRoute: typeof IndexRoute
  DashboardRoute: typeof DashboardRoute
  LoginRoute: typeof LoginRoute
  ProductsRoute: typeof ProductsRoute
  ReportsRoute: typeof ReportsRoute
  ReturnsRoute: typeof ReturnsRoute
  RepairsRoute: typeof RepairsRoute
  DealsRoute: typeof DealsRoute
  SettingsRoute: typeof SettingsRoute
  CustomersRoute: typeof CustomersRoute
  SuppliersRoute: typeof SuppliersRoute
  AuditLogRoute: typeof AuditLogRoute
  DamagedGoodsRoute: typeof DamagedGoodsRoute
  InstallmentsRoute: typeof InstallmentsRoute
  InventoryRoute: typeof InventoryRoute
  InvoicesIdRoute: typeof InvoicesIdRoute
  InvoicesIndexRoute: typeof InvoicesIndexRoute
}
const rootRouteChildren: RootRouteChildren = {
  IndexRoute, DashboardRoute, LoginRoute, ProductsRoute,
  ReportsRoute, ReturnsRoute, RepairsRoute, DealsRoute, SettingsRoute,
  CustomersRoute, SuppliersRoute, AuditLogRoute, DamagedGoodsRoute, InstallmentsRoute, InventoryRoute,
  InvoicesIdRoute, InvoicesIndexRoute,
}
export const routeTree = rootRouteImport._addFileChildren(rootRouteChildren)._addFileTypes<FileRouteTypes>()
