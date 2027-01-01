import { Back, Field, Popover, Select } from '@/components/form';
import { SendForm } from '@/components/SendForm';
import { SubmitButton } from '@/components/SubmitButton';
import { HOW, inDays } from '@/lib/quotation/parts';
import { addFollowUp } from './actions';

/** Write down a contact with the client, and when to try again. */
export function FollowUp({ id, no, back, today, cls }: { id: string; no: string; back: string; today: string; cls?: string }) {
  return (
    <Popover label="Write a follow-up" title={`Follow-up on ${no}`} cls={cls}>
      <SendForm action={addFollowUp}><Back to={back} /><input type="hidden" name="id" value={id} />
        <Field label="Date" name="done_on" type="date" defaultValue={today} required /><Select label="How" name="how" options={HOW} defaultValue="Phone call" required />
        <Field label="What the client said" name="note" type="textarea" required /><Field label="Follow up again on" name="next_on" type="date" defaultValue={inDays(3)} hint="Empty = no next follow-up" />
        <SubmitButton className="btn acc">Save the follow-up</SubmitButton></SendForm></Popover>);
}
