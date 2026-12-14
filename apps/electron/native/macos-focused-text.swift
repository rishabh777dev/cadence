import ApplicationServices
import Cocoa
import Foundation

struct FocusedFieldResult: Encodable {
  let app: String
  let text: String
}

let maxChars = 4096
let frontApp = NSWorkspace.shared.frontmostApplication
let appName = frontApp?.localizedName ?? ""

let systemWide = AXUIElementCreateSystemWide()
var focusedRef: CFTypeRef?
let err = AXUIElementCopyAttributeValue(
  systemWide,
  kAXFocusedUIElementAttribute as CFString,
  &focusedRef
)

guard err == .success, let focused = focusedRef else {
  exit(1)
}

let axElement = focused as! AXUIElement

func getStringAttr(_ el: AXUIElement, _ attr: CFString) -> String? {
  var valueRef: CFTypeRef?
  let status = AXUIElementCopyAttributeValue(el, attr, &valueRef)
  guard status == .success, let str = valueRef as? String else { return nil }
  return str
}

let role = getStringAttr(axElement, kAXRoleAttribute as CFString) ?? ""
let subrole = getStringAttr(axElement, kAXSubroleAttribute as CFString) ?? ""
if role == "AXSecureTextField" || subrole == "AXSecureTextField" {
  exit(1)
}

guard var value = getStringAttr(axElement, kAXValueAttribute as CFString) else {
  exit(1)
}

if value.count > maxChars {
  value = String(value.suffix(maxChars))
}

let encoder = JSONEncoder()
if let data = try? encoder.encode(FocusedFieldResult(app: appName, text: value)),
   let json = String(data: data, encoding: .utf8) {
  print(json)
  exit(0)
}
exit(1)
