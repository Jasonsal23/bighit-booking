export type AppointmentStatus = "booked" | "completed" | "no_show" | "cancelled";
export type PaymentStatus = "unpaid" | "paid";
export type AppointmentSource = "online" | "manual";
export type ReminderType = "24h_reminder" | "1h_reminder" | "comeback";

export interface Shop {
  id: string;
  name: string;
  timezone: string;
  address: string | null;
}

export interface ShopHours {
  id: string;
  shop_id: string;
  day_of_week: number;
  open_time: string | null;
  close_time: string | null;
  is_closed: boolean;
}

export interface BarberHours {
  id: string;
  barber_id: string;
  day_of_week: number;
  open_time: string | null;
  close_time: string | null;
  is_closed: boolean;
}

export interface BarberTimeOff {
  id: string;
  barber_id: string;
  date: string;
  is_closed: boolean;
  open_time: string | null;
  close_time: string | null;
  reason: string | null;
}

export interface Barber {
  id: string;
  shop_id: string;
  auth_user_id: string | null;
  name: string;
  photo_url: string | null;
  role: "barber" | "owner";
  active: boolean;
  /** false = staff-only login (owner/admin), never shown as a bookable barber */
  bookable: boolean;
  sort_order: number;
  push_token: string | null;
}

export interface Service {
  id: string;
  shop_id: string;
  barber_id: string;
  name: string;
  duration_minutes: number;
  price_cents: number;
  active: boolean;
}

export interface Customer {
  id: string;
  shop_id: string;
  auth_user_id: string | null;
  email: string | null;
  name: string;
  phone: string;
  last_visit_at: string | null;
  push_token: string | null;
}

export interface Appointment {
  id: string;
  shop_id: string;
  barber_id: string;
  service_id: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  payment_status: PaymentStatus;
  source: AppointmentSource;
}

export interface Database {
  public: {
    Tables: {
      shops: { Row: Shop; Insert: Partial<Shop>; Update: Partial<Shop> };
      shop_hours: { Row: ShopHours; Insert: Partial<ShopHours>; Update: Partial<ShopHours> };
      barbers: { Row: Barber; Insert: Partial<Barber>; Update: Partial<Barber> };
      services: { Row: Service; Insert: Partial<Service>; Update: Partial<Service> };
      customers: { Row: Customer; Insert: Partial<Customer>; Update: Partial<Customer> };
      appointments: { Row: Appointment; Insert: Partial<Appointment>; Update: Partial<Appointment> };
    };
  };
}
