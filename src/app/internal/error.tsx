"use client";

export default function InternalError({ retry }: { retry: () => void }) {
  return (
    <main className="ui-page">
      <section className="ui-panel ui-panel-body">
        <div role="alert">
          <h1>Không tải được trang nội bộ</h1>
          <p className="ui-page-description">Đã xảy ra lỗi khi tải nội dung trang.</p>
        </div>
        <button className="ui-button ui-button-primary mt-4" onClick={retry} type="button">
          Thử lại
        </button>
      </section>
    </main>
  );
}
