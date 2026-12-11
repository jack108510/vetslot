import ExpoModulesCore
import PassKit

public class EmptySlotApplePayButtonModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EmptySlotApplePayButton")
    View(EmptySlotApplePayButtonView.self) {
      Events("onPress")
      Prop("disabled") { (view: EmptySlotApplePayButtonView, disabled: Bool) in
        view.button.isEnabled = !disabled
        view.button.alpha = disabled ? 0.5 : 1
      }
    }
  }
}

class EmptySlotApplePayButtonView: ExpoView {
  let onPress = EventDispatcher()
  let button = PKPaymentButton(paymentButtonType: .plain, paymentButtonStyle: .black)
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addSubview(button)
    button.addTarget(self, action: #selector(pay), for: .touchUpInside)
  }
  override func layoutSubviews() { super.layoutSubviews(); button.frame = bounds }
  @objc private func pay() { onPress([:]) }
}
