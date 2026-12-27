/** The queue needs a front door: the ticket dialog builds the API payload. */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import "@/i18n";

import { WalkInTicketDialog } from "@/features/reception";

const barbers = [{ id: 7, display_name: "Barber Seven" }] as never;
const services = [{ id: 3, name: "Haircut" }] as never;

function renderDialog(onSubmit = vi.fn()) {
  render(
    <WalkInTicketDialog
      open
      onOpenChange={() => {}}
      barbers={barbers}
      services={services}
      onSubmit={onSubmit}
      saving={false}
    />,
  );
  return onSubmit;
}

describe("WalkInTicketDialog", () => {
  it("cannot submit without a name and phone", () => {
    renderDialog();
    const save = screen.getByRole("button", { name: "تسجيل التذكرة" });
    expect(save).toBeDisabled();
  });

  it("submits the trimmed identity and the optional picks", () => {
    const onSubmit = renderDialog();

    fireEvent.change(screen.getByLabelText(/اسم العميل/), {
      target: { value: "  Mona  " },
    });
    fireEvent.change(screen.getByLabelText(/رقم الهاتف/), {
      target: { value: " 01001234567 " },
    });
    fireEvent.change(screen.getByLabelText(/الخدمة/), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(/الخبير المطلوب/), {
      target: { value: "7" },
    });

    fireEvent.click(screen.getByRole("button", { name: "تسجيل التذكرة" }));

    expect(onSubmit).toHaveBeenCalledWith({
      customer_first_name: "Mona",
      customer_phone: "01001234567",
      service_id: 3,
      requested_barber_id: 7,
      queue_note: null,
    });
  });
});
