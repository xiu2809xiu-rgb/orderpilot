// Import from "@/lib/actions": this also registers the built-in actions.
import "./builtin";

export {
  actionsFor,
  listActions,
  registerAction,
  type ActionContext,
  type AppAction,
} from "./registry";
