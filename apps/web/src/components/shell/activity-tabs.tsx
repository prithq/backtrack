import { route } from "@/lib/navigation";
import { Tabs } from "./tabs";

export function ActivityTabs({slug}:{slug:string}) {
  return <div className="mt-5"><Tabs label="Activity" items={[
    {label:"Actions",href:route.actions(slug)},
    {label:"GitHub",href:route.activity(slug)},
    {label:"Notifications",href:route.notifications(slug)}
  ]}/></div>;
}
