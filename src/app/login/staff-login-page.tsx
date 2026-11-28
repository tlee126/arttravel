import Image from "next/image";
import { AuthCard } from "@/app/components/auth-card";
import { CustomerLandscapeBackground } from "@/app/components/customer-landscape-background";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { LoginForm } from "./login-form";
import { StaffLoginScene } from "./staff-login-scene";
import styles from "./staff-login.module.css";

export function StaffLoginPage() {
  return (
    <div className={`staff-login-layout ${styles.layout}`}>
      <CustomerLandscapeBackground
        landscapeSizes="(min-width: 80rem) min(34rem, calc(50vw - 29rem), 60vh), 1px"
        extraCloud={
          <Image
            alt=""
            className={`customer-cloud-image customer-cloud-one ${styles.extraCloud}`}
            fetchPriority="low"
            height={887}
            sizes="(min-width: 48rem) min(13rem, 20vw), 1px"
            src="/decorations/cloud-ornament-02.webp"
            width={1774}
          />
        }
      />
      <AuthCard
        titleId="staff-login-title"
        title="Đăng nhập nội bộ"
        welcome="Chào mừng trở lại"
        description="Đăng nhập bằng tài khoản nhân viên do quản trị viên cấp."
        scene={<StaffLoginScene />}
        brand={
          <Link aria-label="ArtTravel, trang chủ" className="staff-login-brand" href="/">
            <Image alt="" height={350} src="/brand/arttravel-logo.webp?v=20261119-171342-1000w" unoptimized width={1000} />
          </Link>
        }
      >
        <LoginForm />
      </AuthCard>
    </div>
  );
}
