import { useState } from "react";
import { X } from "lucide-react";
import PersonalInfo from "./PersonalInfo";
import OtpModal from "../../OtpModal/OtpModal";
import { FormProvider, useForm } from "react-hook-form";
import {
  useForgotPasswordMutation,
  useUpdatePasswordMutation,
} from "../../../store/services/authApi";
import Password from "./Password";

const ForgotPasswordModal = ({ isOpen, onClose, isUpdateSuccess, role }) => {
  const [forgotPassword, { isLoading, isError, error }] =
    useForgotPasswordMutation();

  const [updatePassword, { isError: updateError, isLoading: updateLoading }] =
    useUpdatePasswordMutation();

  const [showOtp, setShowOtp] = useState(false);
  const [email, setEmail] = useState(null);
  const [resetToken, setResetToken] = useState(null);
  const isVerified = Boolean(resetToken);
  const methods = useForm();

  if (!isOpen) return null;

  const activeBtn =
    "py-2 px-4 rounded-2xl bg-[#0A6E5C] text-sm font-semibold text-white hover:bg-[#095847]";
  const disabledBtn =
    "py-2 px-4 rounded-2xl bg-[#0A6E5C]/70 text-sm font-semibold text-white cursor-not-allowed";

  const handlePasswordResetOtp = async ({ email: emailInput }) => {
    try {
      await forgotPassword({ email: emailInput, role }).unwrap();
      setEmail(emailInput);
      setShowOtp(true);
    } catch {
      // ignore error
    }
  };

  const updateNewPassword = async (data) => {
    try {
      await updatePassword({ email, password: data.password, resetToken }).unwrap();
      isUpdateSuccess(true);
      onClose();
    } catch {
      // ignore error
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
      <div className="relative w-full max-w-[540px] rounded-[32px] border border-[#DDE7E2] bg-white shadow-2xl p-8 sm:p-10 animate-in fade-in zoom-in-95 duration-300">
        <button
          onClick={onClose}
          className="absolute right-6 top-6 flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F7F5] text-gray-500 transition hover:bg-[#E8F3EE] hover:text-[#0A6E5C]"
        >
          <X size={20} />
        </button>

        <div className="text-center">
          <h2 className="text-2xl leading-none font-black tracking-tight text-[#111827]">
            Reset Password
          </h2>
          <p className="mt-4 text-xs text-[#6B7280]">
            {isVerified
              ? "Enter your new password"
              : "Enter your registered email address to receive password reset instructions."}
          </p>
        </div>

        <form
          className="mt-10 space-y-7"
          onSubmit={methods.handleSubmit(
            isVerified ? updateNewPassword : handlePasswordResetOtp,
          )}
        >
          <div>
            <FormProvider {...methods}>
              {isVerified ? <Password /> : <PersonalInfo worker={false} login={true} />}
            </FormProvider>
          </div>

          {isError && (
            <div className="text-center">
              <span className="italic text-red-600/90 text-sm bg-red-500/10 py-1.5 px-10 rounded-xl">
                {error?.data?.message}
              </span>
            </div>
          )}
          {updateError && (
            <div className="text-center">
              <span className="italic text-red-600/90 text-sm bg-red-500/10 py-1.5 px-10 rounded-xl">
                {updateError?.data?.message}
              </span>
            </div>
          )}

          <div className="text-center">
            <button
              type="submit"
              disabled={isLoading || updateLoading}
              className={isLoading || updateLoading ? disabledBtn : activeBtn}
            >
              {isLoading
                ? "Sending OTP.."
                : isVerified
                  ? "Update Password"
                  : updateLoading
                    ? "Updating Password"
                    : "Send Reset Otp"}
            </button>
            {isVerified && (
              <button
                type="button"
                disabled={updateLoading}
                className="ml-3 text-sm text-[#0A6E5C] underline"
                onClick={() => {
                  setResetToken(null);
                  methods.reset({ email });
                }}
              >
                Request a new code
              </button>
            )}
          </div>
        </form>
      </div>
      {showOtp && (
        <OtpModal
          show={setShowOtp}
          email={email}
          reSendOtp={() => handlePasswordResetOtp({ email })}
          onPasswordResetVerified={setResetToken}
        />
      )}
    </div>
  );
};

export default ForgotPasswordModal;
