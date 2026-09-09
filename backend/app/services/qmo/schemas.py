from pydantic import BaseModel
from typing import Optional


class PortConfigSchema(BaseModel):
    port_name: str
    lane_type: str
    direction: str
    type_track: str
    stage: str
    stage_pct: float
    num_lanes: int
    process_time_sec: float
    max_wait_min: float
    lanes_per_employee: float
    employee_role: Optional[str] = None

    class Config:
        from_attributes = True


class PortConfigUpdate(BaseModel):
    stage_pct: Optional[float] = None
    num_lanes: Optional[int] = None
    process_time_sec: Optional[float] = None
    max_wait_min: Optional[float] = None
    lanes_per_employee: Optional[float] = None
    employee_role: Optional[str] = None


class EmployeeSchema(BaseModel):
    port_name: str
    employee_role: str
    shift_1: int = 0
    shift_2: int = 0
    shift_3: int = 0

    class Config:
        from_attributes = True


class EmployeeUpdate(BaseModel):
    shift_1: Optional[int] = None
    shift_2: Optional[int] = None
    shift_3: Optional[int] = None


class QMORunResponse(BaseModel):
    run_id: str
    port: str
    lanes_rows: int = 0
    daily_metrics_rows: int = 0
    shift_summary_rows: int = 0
    dates_processed: int = 0
    error: Optional[str] = None


class LanesResultSchema(BaseModel):
    port_name: str
    lane_type: str
    direction: str
    stage: str
    type_track: str
    date: str
    shift: str
    hour: int
    total_volume: int
    stage_volume: int
    peak_factor: Optional[float]
    effective_volume: int
    ideal_lanes_uncapped: int
    ideal_lanes: int
    available_lanes: Optional[int] = None
    lanes_to_open: int
    employee_role: Optional[str]
    ideal_emp_uncapped: int
    ideal_emp_needed: int
    employees_assigned: int
    available_manpower: int
    employee_constrained: str
    lane_capacity: int
    vehicles_to_wait: int
    vehicles_no_wait: int
    utilization_pct: Optional[float]
    status: str
    productivity_per_lane: Optional[float]
    productivity_per_employee: Optional[float]
    is_weekend: bool
    sustained_peak: str
    sustained_peak_duration: int
    accumulated_waiting_vehicles: int
    suggested_extra_lanes: int
    suggested_extra_staff: int

    class Config:
        from_attributes = True


class DailyMetricsSchema(BaseModel):
    port_name: str
    lane_type: str
    direction: str
    type_track: str
    date: str
    total_process_time_sec_median: Optional[float]
    total_process_time_sec_mean: Optional[float]
    total_process_time_sec_p90: Optional[float]
    total_wait_time_sec_median: Optional[float]
    total_wait_time_sec_mean: Optional[float]
    total_wait_time_sec_p90: Optional[float]

    class Config:
        from_attributes = True


class ShiftSummarySchema(BaseModel):
    port_name: str
    lane_type: str
    direction: str
    date: str
    shift: str
    lanes_open: int
    required_lanes: Optional[int] = None
    available_lanes: Optional[int] = None
    lane_gap: Optional[int] = None
    capacity_issue_count: Optional[int] = None
    bottleneck_stage: Optional[str] = None
    bottleneck_lane_type: Optional[str] = None
    bottleneck_direction: Optional[str] = None
    bottleneck_required_lanes: Optional[int] = None
    bottleneck_available_lanes: Optional[int] = None
    bottleneck_lane_gap: Optional[int] = None
    employees_assigned: int
    required_staff: Optional[int] = None
    available_staff: Optional[int] = None
    staff_gap: Optional[int] = None
    staff_issue_count: Optional[int] = None
    bottleneck_role: Optional[str] = None
    bottleneck_required_staff: Optional[int] = None
    bottleneck_available_staff: Optional[int] = None
    bottleneck_staff_gap: Optional[int] = None
    utilization_pct: Optional[float]
    status: str

    class Config:
        from_attributes = True
