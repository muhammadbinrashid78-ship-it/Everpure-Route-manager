export type UserRole = 'admin' | 'manager' | 'driver';

export type EmployeeRole = 'admin' | 'manager' | 'driver' | 'helper';

export type VehicleStatus = 'active' | 'maintenance' | 'inactive';

export type DeliveryStatus =
  | 'pending'
  | 'delivered'
  | 'unavailable'
  | 'refused'
  | 'rescheduled'
  | 'skipped_by_admin';

export type AssignmentStatus = 'planned' | 'in_progress' | 'completed';

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export const ALL_DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface Profile {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  role: UserRole;
  canManageDailyAssignments: boolean;
}

export interface Employee {
  id: string;
  profileId?: string | null;
  employeeCode: string;
  fullName: string;
  phone: string;
  role: EmployeeRole;
  active: boolean;
  notes?: string;
}

export interface Vehicle {
  id: string;
  name: string;
  registrationNo?: string;
  capacityBottles: number;
  defaultDriverId?: string | null;
  defaultHelperId?: string | null;
  status: VehicleStatus;
  notes?: string;
}

export interface Customer {
  id: string;
  originalCustomerId: string;
  name: string;
  phone: string;
  address: string;
  area: string;
  latitude: number | null;
  longitude: number | null;
  googleMapsUrl?: string;
  assignedRouteId: string | null;
  deliveryDays: DayOfWeek[];
  expectedBottles: number;
  active: boolean;
}

export interface RouteStop {
  id: string;
  routeId: string;
  customerId: string;
  stopOrder: number;
  expectedBottlesOverride?: number | null;
}

export interface DeliveryRoute {
  id: string;
  routeCode: string;
  name: string;
  areaSummary: string;
  deliveryDays: DayOfWeek[];
  defaultVehicleId: string | null;
  defaultDriverId: string | null;
  defaultHelperId: string | null;
  active: boolean;
  sequenceVersion: number;
}

export interface DailyRouteAssignment {
  id: string;
  serviceDate: string;
  routeId: string;
  tripNumber: number;
  vehicleId: string | null;
  driverId: string | null;
  helperId: string | null;
  status: AssignmentStatus;
  sequenceVersionSnapshot: number;
  startedAt?: string | null;
}

export interface DailyStopStatus {
  id: string;
  assignmentId: string;
  serviceDate: string;
  routeId: string;
  customerId: string;
  stopOrder: number;
  expectedBottles: number;
  deliveredBottles: number;
  status: DeliveryStatus;
  reason?: string;
  skipAuthorized: boolean;
  sequenceVersion: number;
  clientMutationId?: string | null;
  updatedAt: string;
}

export interface OfflineMutation {
  mutationId: string;
  stopId: string;
  assignmentId: string;
  routeId: string;
  customerName: string;
  status: DeliveryStatus;
  deliveredBottles: number;
  reason?: string;
  sequenceVersion: number;
  queuedAt: string;
  conflict?: boolean;
  conflictMessage?: string;
}

export interface EverpureDataset {
  serviceDate: string;
  employees: Employee[];
  vehicles: Vehicle[];
  routes: DeliveryRoute[];
  routeStops: RouteStop[];
  customers: Customer[];
  dailyAssignments: DailyRouteAssignment[];
  dailyStops: DailyStopStatus[];
}

export type AppTab =
  | 'dashboard'
  | 'driver'
  | 'customers'
  | 'map'
  | 'routes'
  | 'vehicles'
  | 'employees'
  | 'setup';
