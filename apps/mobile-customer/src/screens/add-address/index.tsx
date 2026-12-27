import { AddressForm } from '@/components/address-form';

/** C08 Saved Addresses / Add address (Location off, First address); from the booking form the new address is also picked. */
export function AddAddressScreen({ pickAfterSave = false }: { pickAfterSave?: boolean }) {
  return <AddressForm pickAfterSave={pickAfterSave} />;
}
